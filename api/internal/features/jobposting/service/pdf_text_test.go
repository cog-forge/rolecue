package service

import (
	"context"
	"fmt"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// changingParser reads a PDF differently on every call, as a model can.
type changingParser struct {
	calls       int
	failFirst   bool
	hadDeadline bool
}

func (p *changingParser) Parse(ctx context.Context, data []byte) (string, error) {
	p.calls++
	_, p.hadDeadline = ctx.Deadline()
	if p.failFirst && p.calls == 1 {
		return "", apperror.New(apperror.CodeInvalidPDF, "Choose a valid PDF up to 5 MB.")
	}
	return fmt.Sprintf("%s read %d", validText(), p.calls), nil
}

// The upload reads the PDF once; Create reads the stored PDF again and gets the text the Recruiter reviewed,
// without a second model read.
func TestCreateReusesTheUploadRead(t *testing.T) {
	repo, store, parser := &fakeRepository{}, newStore(), &changingParser{}
	s, err := New(repo, store, parser)
	if err != nil {
		t.Fatal(err)
	}
	ctx, recruiter := context.Background(), uuid.New()
	uploaded, err := s.UploadDocument(ctx, recruiter, "recruiter", fakePDF(validText()))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, recruiter, "recruiter", validCreate(uploaded.DocumentID)); err != nil {
		t.Fatal(err)
	}
	if parser.calls != 1 {
		t.Fatalf("parser calls = %d, want 1", parser.calls)
	}
	if repo.created.RawText != uploaded.RawText {
		t.Fatal("the stored text is not the text the upload returned")
	}
	if !parser.hadDeadline {
		t.Fatal("the PDF read had no deadline")
	}
}

// Other bytes are read on their own, and a failed read is not remembered.
func TestPDFTextsKeyOnContentAndSkipFailures(t *testing.T) {
	parser := &changingParser{failFirst: true}
	texts, ctx := newPDFTexts(), context.Background()
	if _, err := texts.read(ctx, fakePDF(validText()), parser.Parse); err == nil {
		t.Fatal("the first read did not fail")
	}
	first, err := texts.read(ctx, fakePDF(validText()), parser.Parse)
	if err != nil {
		t.Fatal(err)
	}
	if again, _ := texts.read(ctx, fakePDF(validText()), parser.Parse); again != first {
		t.Fatal("the same bytes were read again")
	}
	if other, _ := texts.read(ctx, fakePDF(validText()+" other"), parser.Parse); other == first {
		t.Fatal("other bytes got the remembered text")
	}
	if parser.calls != 3 {
		t.Fatalf("parser calls = %d, want 3", parser.calls)
	}
}
