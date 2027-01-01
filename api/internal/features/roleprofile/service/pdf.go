package service

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/subproc"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"go.uber.org/zap"
)

const MaxPDFBytes int64 = 5 << 20

type PDFParser interface {
	Parse(context.Context, []byte) (string, error)
}
type PopplerParser struct{}

// limitWriter bounds subprocess output while continuing to drain the pipe.
type limitWriter struct {
	bytes.Buffer
	overflow bool
}

func (w *limitWriter) Write(p []byte) (int, error) {
	n := len(p)
	remaining := (1 << 20) - w.Len()
	if n > remaining {
		w.overflow = true
		p = p[:remaining]
	}
	_, _ = w.Buffer.Write(p)
	return n, nil
}

// exitClass classifies a failed subprocess without its output, which can contain document text.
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

func (PopplerParser) Parse(ctx context.Context, data []byte) (string, error) {
	text, err := ExtractPDFText(ctx, data)
	if err != nil {
		return "", err
	}
	return NormalizeInput(text)
}

// ExtractPDFText returns the text layer of a PDF as it is, without the length rules of a JD.
func ExtractPDFText(ctx context.Context, data []byte) (text string, err error) {
	// Only counts, tool names and exit classes are logged; stderr and extracted text never are.
	var tool, exit string
	var chars int
	done := logger.Start(ctx, "roleprofile.pdf_parse", zap.Int("size_bytes", len(data)))
	defer func() {
		fields := []zap.Field{zap.Int("length_chars", chars)}
		if tool != "" {
			fields = append(fields, zap.String("tool", tool))
		}
		if exit != "" {
			fields = append(fields, zap.String("exit_class", exit))
		}
		done(err, fields...)
	}()
	if len(data) == 0 || int64(len(data)) > MaxPDFBytes || !bytes.HasPrefix(data, []byte("%PDF-")) {
		return "", apperror.New(apperror.CodeInvalidPDF, "Choose a valid PDF up to 5 MB.")
	}
	tool = "pdftotext"
	pdftotext, err := exec.LookPath("pdftotext")
	if err != nil {
		exit = "not_installed"
		return "", apperror.New(apperror.CodePDFUnavailable, "PDF reading is unavailable. Paste your JD text to continue.")
	}
	tool = "pdfinfo"
	info, err := exec.LookPath("pdfinfo")
	if err != nil {
		exit = "not_installed"
		return "", apperror.New(apperror.CodePDFUnavailable, "PDF reading is unavailable. Paste your JD text to continue.")
	}
	dir, err := os.MkdirTemp("", "rolecue-pdf-")
	if err != nil {
		return "", apperror.New(apperror.CodeInternal, "Could not read this PDF. Please retry.")
	}
	defer func() { _ = os.RemoveAll(dir) }()
	path := dir + "/source.pdf"
	if err = os.WriteFile(path, data, 0600); err != nil {
		return "", apperror.New(apperror.CodeInternal, "Could not read this PDF. Please retry.")
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	metadata := popplerCommand(ctx, info, path)
	var details limitWriter
	metadata.Stdout = &details
	if err = metadata.Run(); err != nil || details.overflow {
		exit = "output_too_large"
		if err != nil {
			exit = exitClass(err)
		}
		return "", apperror.New(apperror.CodeInvalidPDF, "This PDF could not be read. Use an unencrypted PDF with selectable text, or paste your JD.")
	}
	for _, line := range strings.Split(details.String(), "\n") {
		if strings.HasPrefix(line, "Encrypted:") && strings.HasPrefix(strings.TrimSpace(strings.TrimPrefix(line, "Encrypted:")), "yes") {
			return "", apperror.New(apperror.CodeInvalidPDF, "Encrypted PDFs are not supported. Use an unencrypted copy or paste your JD text.")
		}
	}
	tool = "pdftotext"
	cmd := popplerCommand(ctx, pdftotext, "-layout", "-enc", "UTF-8", "-nopgbrk", path, "-")
	var output limitWriter
	cmd.Stdout = &output
	// Discard stderr: it can contain document text and internal paths.
	if err = cmd.Run(); err != nil {
		exit = exitClass(err)
		return "", apperror.New(apperror.CodeInvalidPDF, "This PDF could not be read. Use an unencrypted PDF with selectable text, or paste your JD.")
	}
	chars = utf8.RuneCount(output.Bytes())
	if output.overflow {
		exit = "output_too_large"
		return "", apperror.New(apperror.CodeJDTooLong, "The PDF contains too much text. Use a JD of 100–20,000 characters.")
	}
	if len(bytes.TrimSpace(output.Bytes())) == 0 {
		return "", apperror.New(apperror.CodePDFNoText, "This PDF has no readable text. Scanned PDFs need OCR; paste your JD text instead.")
	}
	return output.String(), nil
}

// popplerCommand builds a Poppler subprocess with a scrubbed environment so untrusted PDFs never run
// with API credentials in the child environment.
func popplerCommand(ctx context.Context, binary string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, binary, args...)
	cmd.Env = subproc.MinimalEnv("LC_ALL=C")
	return cmd
}

// MaxRenderedPages is the most pages the model reads. A longer PDF is read as text by Poppler instead: a JD is
// a few pages, and every page is an image the model has to be sent and paid for.
const MaxRenderedPages = 6

// pageImageBytes bounds one rendered page, so a crafted page cannot grow the model request without limit.
const pageImageBytes = 4 << 20

// ErrNotRenderable means the PDF cannot be shown to a model as page images (too many pages, encrypted, a tool
// missing, a page that failed). The caller reads the file as text instead; the cause is never the user's text.
var ErrNotRenderable = errors.New("pdf cannot be rendered to page images")

// RenderPDFPages renders each page of a PDF to a PNG, in page order, for a model that reads images. It runs
// pdfinfo and pdftoppm with a scrubbed environment, like PopplerParser. Anything it cannot do returns
// ErrNotRenderable.
func RenderPDFPages(ctx context.Context, data []byte) ([][]byte, error) {
	if len(data) == 0 || int64(len(data)) > MaxPDFBytes || !bytes.HasPrefix(data, []byte("%PDF-")) {
		return nil, ErrNotRenderable
	}
	pdfinfo, err := exec.LookPath("pdfinfo")
	if err != nil {
		return nil, ErrNotRenderable
	}
	pdftoppm, err := exec.LookPath("pdftoppm")
	if err != nil {
		return nil, ErrNotRenderable
	}
	dir, err := os.MkdirTemp("", "rolecue-pdf-pages-")
	if err != nil {
		return nil, ErrNotRenderable
	}
	defer func() { _ = os.RemoveAll(dir) }()
	path := filepath.Join(dir, "source.pdf")
	if err = os.WriteFile(path, data, 0600); err != nil {
		return nil, ErrNotRenderable
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	info := popplerCommand(ctx, pdfinfo, path)
	var details limitWriter
	info.Stdout = &details
	if err = info.Run(); err != nil || details.overflow {
		return nil, ErrNotRenderable
	}
	pages := 0
	for _, line := range strings.Split(details.String(), "\n") {
		switch {
		case strings.HasPrefix(line, "Encrypted:") && strings.HasPrefix(strings.TrimSpace(strings.TrimPrefix(line, "Encrypted:")), "yes"):
			return nil, ErrNotRenderable
		case strings.HasPrefix(line, "Pages:"):
			pages, _ = strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(line, "Pages:")))
		}
	}
	if pages < 1 || pages > MaxRenderedPages {
		return nil, ErrNotRenderable
	}
	// 120 dpi keeps 10 pt text legible to a vision model at about 1000 x 1400 pixels a page.
	render := popplerCommand(ctx, pdftoppm, "-png", "-r", "120", "-f", "1", "-l", strconv.Itoa(pages), path, filepath.Join(dir, "page"))
	if err = render.Run(); err != nil {
		return nil, ErrNotRenderable
	}
	files, err := filepath.Glob(filepath.Join(dir, "page-*.png"))
	if err != nil || len(files) != pages {
		return nil, ErrNotRenderable
	}
	sort.Strings(files)
	images := make([][]byte, 0, len(files))
	for _, file := range files {
		image, err := os.ReadFile(file)
		if err != nil || len(image) == 0 || len(image) > pageImageBytes {
			return nil, ErrNotRenderable
		}
		images = append(images, image)
	}
	return images, nil
}
