package extract

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
)

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func reason(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Reason
	}
	return ""
}

func needPoppler(t *testing.T) {
	t.Helper()
	for _, tool := range []string{"pdftotext", "pdfinfo"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skipf("%s is not installed", tool)
		}
	}
}

func TestExtract_PDF(t *testing.T) {
	needPoppler(t)
	got, err := New().Extract(context.Background(), domain.MimePDF, fixture(t, "text.pdf"))
	if err != nil {
		t.Fatal(err)
	}
	if got.Pages != 1 || !strings.Contains(got.Text, "Senior Backend Engineer") || !strings.Contains(got.Text, "PostgreSQL") {
		t.Fatalf("pages %d text %q", got.Pages, got.Text)
	}
}

func TestExtract_ScanIsRejected(t *testing.T) {
	needPoppler(t)
	_, err := New().Extract(context.Background(), domain.MimePDF, fixture(t, "scan.pdf"))
	if reason(err) != domain.ReasonScanned {
		t.Fatalf("err = %v", err)
	}
}

func TestExtract_DOCX(t *testing.T) {
	got, err := New().Extract(context.Background(), domain.MimeDOCX, fixture(t, "faq.docx"))
	if err != nil {
		t.Fatal(err)
	}
	want := "# Hiring process\n\nWe run three interview rounds.\n\nEach round lasts one hour.\n\n## Remote work\n\nStaff may work from home two days a week."
	if got.Text != want {
		t.Fatalf("text = %q", got.Text)
	}
}

func TestExtract_Markdown(t *testing.T) {
	got, err := New().Extract(context.Background(), domain.MimeMarkdown, fixture(t, "notes.md"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(got.Text, "# Team culture") || !strings.Contains(got.Text, "## Reviews") {
		t.Fatalf("text = %q", got.Text)
	}
}

func TestExtract_TextCleansInvisibleCharacters(t *testing.T) {
	got, err := New().Extract(context.Background(), domain.MimeText, []byte("Remote\u200b work is allowed."))
	if err != nil {
		t.Fatal(err)
	}
	if got.Text != "Remote work is allowed." {
		t.Fatalf("text = %q", got.Text)
	}
}

func TestExtract_Unsupported(t *testing.T) {
	if _, err := New().Extract(context.Background(), "image/png", []byte("x")); reason(err) != domain.ReasonUnsupported {
		t.Fatalf("png: %v", err)
	}
	if _, err := New().Extract(context.Background(), domain.MimeText, []byte{0xff, 0xfe, 0x00}); reason(err) != domain.ReasonUnsupported {
		t.Fatalf("invalid UTF-8: %v", err)
	}
	if _, err := New().Extract(context.Background(), domain.MimeDOCX, []byte("not a zip")); reason(err) != domain.ReasonUnsupported {
		t.Fatalf("broken DOCX: %v", err)
	}
}

func TestExtract_EmptyAndTooLarge(t *testing.T) {
	if _, err := New().Extract(context.Background(), domain.MimeText, []byte("  \n ")); reason(err) != domain.ReasonEmpty {
		t.Fatalf("blank: %v", err)
	}
	big := make([]byte, domain.MaxBytes+1)
	if _, err := New().Extract(context.Background(), domain.MimeText, big); reason(err) != domain.ReasonTooLarge {
		t.Fatalf("over 5 MB: %v", err)
	}
}

type overflowPDF struct{}

func (overflowPDF) Run(context.Context, []byte) (string, int, error) { return "", 0, ErrOutputTooLarge }

func TestExtract_PDFOutputCapFails(t *testing.T) {
	got, err := Extractor{pdf: overflowPDF{}}.Extract(context.Background(), domain.MimePDF, []byte("%PDF-1.4"))
	if reason(err) != domain.ReasonTooLarge || got.Text != "" {
		t.Fatalf("got %q, err %v", got.Text, err)
	}
}

func TestPopplerCommandDoesNotInheritSecrets(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://rolecue:secret@db/rolecue")
	t.Setenv("LLM_API_KEY", "sk-secret")
	t.Setenv("AWS_BEARER_TOKEN_BEDROCK", "bedrock-secret")

	cmd := popplerCommand(context.Background(), "pdfinfo", "in.pdf")
	if cmd.Env == nil {
		t.Fatal("poppler command left cmd.Env nil, which inherits the full process environment")
	}
	for _, entry := range cmd.Env {
		key, _, _ := strings.Cut(entry, "=")
		if key == "DATABASE_URL" || key == "LLM_API_KEY" || key == "AWS_BEARER_TOKEN_BEDROCK" {
			t.Fatalf("secret %q leaked into poppler command env", key)
		}
	}
}
