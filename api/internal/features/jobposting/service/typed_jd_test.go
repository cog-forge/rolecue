package service

import (
	"context"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func typedCreate(text string) domain.CreateInput {
	input := validCreate("")
	input.RawText = text
	return input
}

// A typed JD is stored normalized, as a Role Profile's pasted JD is, with no file and no PDF read.
func TestCreateStoresTypedJD(t *testing.T) {
	repo, store, parser := &fakeRepository{}, newStore(), &changingParser{}
	s, err := New(repo, store, parser)
	if err != nil {
		t.Fatal(err)
	}
	typed := "  Backend   Engineer\r\n\r\n\r\n" + validText() + "\u200b"
	got, err := s.Create(context.Background(), uuid.New(), "recruiter", typedCreate(typed))
	if err != nil {
		t.Fatal(err)
	}
	want := "Backend Engineer\n\n" + strings.TrimSpace(validText())
	if repo.created.ContentPath != "" || repo.created.RawText != want {
		t.Fatalf("content_path=%q text=%q", repo.created.ContentPath, repo.created.RawText)
	}
	if got.HasDocument || got.RawText != want {
		t.Fatalf("has_document=%t text matches=%t", got.HasDocument, got.RawText == want)
	}
	if parser.calls != 0 || store.downloads != 0 {
		t.Fatalf("parser calls=%d downloads=%d", parser.calls, store.downloads)
	}
}

func TestCreateNeedsExactlyOneJDSource(t *testing.T) {
	both := typedCreate(validText())
	both.DocumentID = uuid.NewString()
	for name, input := range map[string]domain.CreateInput{"both": both, "neither": validCreate("")} {
		repo := &fakeRepository{}
		_, err := newService(t, repo, newStore()).Create(context.Background(), uuid.New(), "recruiter", input)
		assertCode(t, err, apperror.CodeValidation)
		if repo.createCalls != 0 {
			t.Fatalf("%s: a posting was stored", name)
		}
	}
	repo := &fakeRepository{}
	_, err := newService(t, repo, newStore()).Create(context.Background(), uuid.New(), "recruiter", typedCreate("Too short."))
	assertCode(t, err, apperror.CodeJDTooShort)
	_, err = newService(t, repo, newStore()).Create(context.Background(), uuid.New(), "recruiter", typedCreate(strings.Repeat("a", MaxTextLength+1)))
	assertCode(t, err, apperror.CodeJDTooLong)
	if repo.createCalls != 0 {
		t.Fatal("a posting was stored with a JD out of range")
	}
}

// On a rejected posting, typed text replaces the JD, including a PDF, which is dropped.
func TestUpdateReplacesJDWithTypedText(t *testing.T) {
	repo, store := pdfPosting(t, validText())
	repo.record.Status = domain.StatusRejected
	text := correctedText()
	got, err := newService(t, repo, store).Update(context.Background(), uuid.New(), "recruiter", repo.record.ID,
		domain.Edit{RawText: domain.StringChange{Present: true, Value: &text}})
	if err != nil {
		t.Fatal(err)
	}
	want := strings.TrimSpace(correctedText())
	if repo.document == nil || repo.document.ContentPath != "" || repo.document.RawText != want {
		t.Fatalf("document = %+v", repo.document)
	}
	if got.HasDocument || got.RawText != want {
		t.Fatalf("has_document=%t text matches=%t", got.HasDocument, got.RawText == want)
	}
}

func TestUpdateTypedTextRules(t *testing.T) {
	text := strings.TrimSpace(validText())
	// Resending the typed JD a posting already has is not a change, so it works while pending.
	repo := &fakeRepository{record: domain.Record{StoredText: &text, JobPosting: domain.JobPosting{ID: uuid.New(), Status: domain.StatusPending}}}
	if _, err := newService(t, repo, newStore()).Update(context.Background(), uuid.New(), "recruiter", repo.record.ID,
		domain.Edit{RawText: domain.StringChange{Present: true, Value: &text}}); err != nil || repo.document != nil {
		t.Fatalf("err=%v document=%v", err, repo.document)
	}
	// A new JD while pending is locked.
	other := correctedText()
	repo = &fakeRepository{record: domain.Record{StoredText: &text, JobPosting: domain.JobPosting{ID: uuid.New(), Status: domain.StatusPending}}}
	_, err := newService(t, repo, newStore()).Update(context.Background(), uuid.New(), "recruiter", repo.record.ID,
		domain.Edit{RawText: domain.StringChange{Present: true, Value: &other}})
	assertCode(t, err, apperror.CodeJobPostingTextLocked)
	// One edit gives a PDF or text, not both, and never null text.
	id := uuid.NewString()
	_, err = newService(t, repo, newStore()).Update(context.Background(), uuid.New(), "recruiter", repo.record.ID,
		domain.Edit{RawText: domain.StringChange{Present: true, Value: &other}, DocumentID: domain.StringChange{Present: true, Value: &id}})
	assertCode(t, err, apperror.CodeValidation)
	_, err = newService(t, repo, newStore()).Update(context.Background(), uuid.New(), "recruiter", repo.record.ID,
		domain.Edit{RawText: domain.StringChange{Present: true}})
	assertCode(t, err, apperror.CodeValidation)
	if repo.updateCalls != 0 {
		t.Fatal("rows were written for a refused edit")
	}
}

func TestDocumentRefusesTypedJD(t *testing.T) {
	text := validText()
	repo := &fakeRepository{record: domain.Record{StoredText: &text, JobPosting: domain.JobPosting{ID: uuid.New()}}}
	_, err := newService(t, repo, newStore()).Document(context.Background(), uuid.New(), "recruiter", repo.record.ID)
	assertCode(t, err, apperror.CodeJDNotFound)
}
