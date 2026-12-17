package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
)

var pngMagic = []byte("\x89PNG\r\n\x1a\n")

func needPoppler(t *testing.T) {
	t.Helper()
	for _, tool := range []string{"pdfinfo", "pdftoppm"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skipf("%s is not installed", tool)
		}
	}
}

// pdfWithPages builds a minimal text PDF of n empty pages.
func pdfWithPages(n int) []byte {
	var b bytes.Buffer
	offsets := []int{}
	obj := func(body string) {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", len(offsets), body)
	}
	b.WriteString("%PDF-1.4\n")
	obj("<< /Type /Catalog /Pages 2 0 R >>")
	kids := make([]string, n)
	for i := range kids {
		kids[i] = fmt.Sprintf("%d 0 R", 3+i)
	}
	obj(fmt.Sprintf("<< /Type /Pages /Count %d /Kids [%s] >>", n, strings.Join(kids, " ")))
	for i := 0; i < n; i++ {
		obj("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>")
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xref)
	return b.Bytes()
}

func TestRenderPDFPagesReturnsOnePNGPerPage(t *testing.T) {
	needPoppler(t)
	pages, err := RenderPDFPages(context.Background(), pdfWithPages(3))
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 3 {
		t.Fatalf("pages = %d, want 3", len(pages))
	}
	for i, page := range pages {
		if !bytes.HasPrefix(page, pngMagic) {
			t.Errorf("page %d is not a PNG", i+1)
		}
	}
}

func TestRenderPDFPagesRefusesWhatTheModelShouldNotSee(t *testing.T) {
	needPoppler(t)
	for name, data := range map[string][]byte{
		"not a pdf":      []byte("hello"),
		"empty":          nil,
		"too many pages": pdfWithPages(MaxRenderedPages + 1),
	} {
		if _, err := RenderPDFPages(context.Background(), data); !errors.Is(err, ErrNotRenderable) {
			t.Errorf("%s: err = %v, want ErrNotRenderable", name, err)
		}
	}
}

func TestRenderPDFPagesReadsTheSampleJD(t *testing.T) {
	needPoppler(t)
	data, err := os.ReadFile("../tests/testdata/jd.pdf")
	if err != nil {
		t.Skip("sample JD is not available")
	}
	pages, err := RenderPDFPages(context.Background(), data)
	if err != nil || len(pages) == 0 {
		t.Fatalf("pages=%d err=%v", len(pages), err)
	}
}
