// Package extract turns an uploaded Recruiter document into plain text for splitting (KAN-416). It accepts PDF with
// a text layer, DOCX, Markdown and plain text; scanned PDFs are refused, there is no OCR.
package extract

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/subproc"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
)

// Extracted is a document's text and, for a PDF, its page count (0 when unknown or not a PDF).
type Extracted struct {
	Text  string
	Pages int
}

// Error is a document the library cannot use, with the domain failure reason shown to the Recruiter.
type Error struct{ Reason string }

func (e *Error) Error() string { return "document cannot be used: " + e.Reason }

func refuse(reason string) error { return &Error{Reason: reason} }

// PDFRunner reads a PDF's text and page count. ErrOutputTooLarge and ErrEncrypted are refusals; any other error
// is a system failure the ingestion job may retry.
type PDFRunner interface {
	Run(ctx context.Context, data []byte) (text string, pages int, err error)
}

var (
	ErrOutputTooLarge = errors.New("pdf text output is over the limit")
	ErrEncrypted      = errors.New("pdf is encrypted")
)

// Extractor reads documents. The zero value is not usable; call New.
type Extractor struct{ pdf PDFRunner }

// New returns an extractor that reads PDFs with Poppler (pdfinfo and pdftotext, as the JD upload does).
func New() Extractor { return Extractor{pdf: poppler{}} }

// Extract returns the cleaned text of the document or an *Error with the reason it cannot be used.
func (e Extractor) Extract(ctx context.Context, mimeType string, data []byte) (Extracted, error) {
	if int64(len(data)) > domain.MaxBytes {
		return Extracted{}, refuse(domain.ReasonTooLarge)
	}
	var out Extracted
	switch mimeType {
	case domain.MimePDF:
		if !bytes.HasPrefix(data, []byte("%PDF-")) {
			return Extracted{}, refuse(domain.ReasonUnsupported)
		}
		text, pages, err := e.pdf.Run(ctx, data)
		switch {
		case errors.Is(err, ErrOutputTooLarge):
			return Extracted{}, refuse(domain.ReasonTooLarge)
		case errors.Is(err, ErrEncrypted):
			return Extracted{}, refuse(domain.ReasonUnsupported)
		case err != nil:
			return Extracted{}, err
		}
		out = Extracted{Text: clean(text), Pages: pages}
		if domain.LooksScanned(out.Text, pages) { // no text layer, or almost none
			return Extracted{}, refuse(domain.ReasonScanned)
		}
	case domain.MimeDOCX:
		text, err := docxText(data)
		if err != nil {
			return Extracted{}, refuse(domain.ReasonUnsupported)
		}
		out = Extracted{Text: clean(text)}
	case domain.MimeMarkdown, domain.MimeText:
		if !utf8.Valid(data) {
			return Extracted{}, refuse(domain.ReasonUnsupported)
		}
		out = Extracted{Text: clean(string(data))}
	default:
		return Extracted{}, refuse(domain.ReasonUnsupported)
	}
	if out.Text == "" {
		return Extracted{}, refuse(domain.ReasonEmpty)
	}
	return out, nil
}

var (
	trailingSpace = regexp.MustCompile(`[ \t]+\n`)
	manyNewlines  = regexp.MustCompile(`\n{3,}`)
)

// clean removes invisible and control characters (the text reaches a model), normalises line ends and keeps at
// most one blank line in a row.
func clean(text string) string {
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	text = textsafe.Clean(text)
	text = trailingSpace.ReplaceAllString(text+"\n", "\n")
	return strings.TrimSpace(manyNewlines.ReplaceAllString(text, "\n\n"))
}

// Poppler limits: a 5 MB PDF rarely holds more than a few hundred KiB of text.
const (
	maxPDFTextBytes = 4 << 20
	pdfTimeout      = 30 * time.Second
)

type poppler struct{}

type capWriter struct {
	bytes.Buffer
	limit    int
	overflow bool
}

func (w *capWriter) Write(p []byte) (int, error) {
	n := len(p)
	if room := w.limit - w.Len(); n > room {
		w.overflow = true
		p = p[:max(room, 0)]
	}
	_, _ = w.Buffer.Write(p)
	return n, nil
}

var (
	pagesLine     = regexp.MustCompile(`(?m)^Pages:\s+(\d+)`)
	encryptedLine = regexp.MustCompile(`(?m)^Encrypted:\s+yes`)
)

// Run never returns the tools' stderr or output in an error: both can contain document text.
func (poppler) Run(ctx context.Context, data []byte) (string, int, error) {
	pdftotext, err := exec.LookPath("pdftotext")
	if err != nil {
		return "", 0, errors.New("pdftotext is not installed")
	}
	pdfinfo, err := exec.LookPath("pdfinfo")
	if err != nil {
		return "", 0, errors.New("pdfinfo is not installed")
	}
	dir, err := os.MkdirTemp("", "rolecue-knowledge-")
	if err != nil {
		return "", 0, err
	}
	defer func() { _ = os.RemoveAll(dir) }()
	path := dir + "/source.pdf"
	if err := os.WriteFile(path, data, 0o600); err != nil {
		return "", 0, err
	}
	ctx, cancel := context.WithTimeout(ctx, pdfTimeout)
	defer cancel()

	info := &capWriter{limit: 64 << 10}
	cmd := popplerCommand(ctx, pdfinfo, path)
	cmd.Stdout = info
	if err := cmd.Run(); err != nil {
		return "", 0, fmt.Errorf("pdfinfo failed: %s", exitClass(err))
	}
	if encryptedLine.MatchString(info.String()) {
		return "", 0, ErrEncrypted
	}
	pages := 0
	if m := pagesLine.FindStringSubmatch(info.String()); m != nil {
		pages, _ = strconv.Atoi(m[1])
	}

	text := &capWriter{limit: maxPDFTextBytes}
	cmd = popplerCommand(ctx, pdftotext, "-enc", "UTF-8", "-nopgbrk", path, "-")
	cmd.Stdout = text
	if err := cmd.Run(); err != nil {
		return "", 0, fmt.Errorf("pdftotext failed: %s", exitClass(err))
	}
	if text.overflow {
		return "", 0, ErrOutputTooLarge
	}
	return text.String(), pages, nil
}

func exitClass(err error) string {
	var exitErr *exec.ExitError
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.As(err, &exitErr):
		return "nonzero_exit"
	default:
		return "run_failed"
	}
}

// popplerCommand builds a Poppler subprocess with a scrubbed environment so untrusted PDFs never run
// with API credentials in the child environment.
func popplerCommand(ctx context.Context, binary string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, binary, args...)
	cmd.Env = subproc.MinimalEnv("LC_ALL=C")
	return cmd
}
