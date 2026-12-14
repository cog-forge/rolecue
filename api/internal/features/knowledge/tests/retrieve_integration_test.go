//go:build integration

package tests

import (
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// passage adds a passage to the document with a unit vector along the axis.
func (e *env) passage(doc uuid.UUID, ordinal int, section, content string, axis int) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	if err := e.pool.QueryRow(e.ctx, `INSERT INTO public.recruiter_document_passages
		(document_id, ordinal, section_title, content, embedding, embedding_model)
		VALUES ($1, $2, $3, $4, $5::vector, 'm') RETURNING id`, doc, ordinal, section, content, vectorLiteral(axis)).Scan(&id); err != nil {
		e.t.Fatal(err)
	}
	return id
}

func unit(axis int) []float32 {
	v := make([]float32, 1536)
	v[axis] = 1
	return v
}

func (e *env) svc() *service.Service {
	return service.NewService(e.repo(), &memStore{objects: map[string]string{}})
}

func TestPostingDocuments_OnlyOwnActiveDocuments(t *testing.T) {
	e := newEnv(t)
	r, other := e.user("recruiter"), e.user("recruiter")
	p := e.posting(r)
	active, review := e.document(r, domain.StatusActive, 0), e.document(r, domain.StatusReview, 0)
	foreign := e.document(other, domain.StatusActive, 0)

	got, err := e.svc().SetPostingDocuments(e.ctx, r, "recruiter", p, []uuid.UUID{active})
	if err != nil || len(got) != 1 || got[0].ID != active {
		t.Fatalf("set: %+v, %v", got, err)
	}
	if _, err := e.svc().SetPostingDocuments(e.ctx, r, "recruiter", p, []uuid.UUID{review}); !errors.Is(err, domain.ErrDocumentNotFound) {
		t.Fatalf("a document in review was linked: %v", err)
	}
	listed, err := e.svc().PostingDocuments(e.ctx, r, "recruiter", p)
	if err != nil || len(listed) != 1 || listed[0].ID != active {
		t.Fatalf("a refused set changed the links: %+v, %v", listed, err)
	}
	if _, err := e.svc().SetPostingDocuments(e.ctx, other, "recruiter", p, nil); !apperror.IsCode(err, apperror.CodeJobPostingNotFound) {
		t.Fatalf("another Recruiter changed the posting: %v", err)
	}
	if got, err := e.svc().SetPostingDocuments(e.ctx, r, "recruiter", p, nil); err != nil || len(got) != 0 {
		t.Fatalf("clearing: %+v, %v", got, err)
	}
	_ = foreign
}

func TestPostingDocuments_ForeignDocumentIsNotFound(t *testing.T) {
	e := newEnv(t)
	r, other := e.user("recruiter"), e.user("recruiter")
	p := e.posting(r)
	foreign := e.document(other, domain.StatusActive, 1)
	if _, err := e.svc().SetPostingDocuments(e.ctx, r, "recruiter", p, []uuid.UUID{foreign}); !errors.Is(err, domain.ErrDocumentNotFound) {
		t.Fatalf("err = %v", err)
	}
	if e.count(`SELECT count(*) FROM public.job_posting_documents WHERE job_posting_id = $1`, p) != 0 {
		t.Fatal("the foreign document was linked")
	}
}

func TestSearch_HybridAndScoped(t *testing.T) {
	e := newEnv(t)
	r, other := e.user("recruiter"), e.user("recruiter")
	p := e.posting(r)
	linked := e.document(r, domain.StatusActive, 0)
	near := e.passage(linked, 1, "Remote work", "Staff may work from home two days a week.", 1)
	pto := e.passage(linked, 2, "Leave", "Everyone gets 15 PTO days.", 2)
	for i := 3; i < 13; i++ {
		e.passage(linked, i, "Filler", "General notes about the office.", 10+i)
	}
	unselected := e.document(r, domain.StatusActive, 0)
	e.passage(unselected, 1, "Remote work", "Unselected document text.", 1)
	inReview := e.document(r, domain.StatusReview, 0)
	e.passage(inReview, 1, "Remote work", "Review document text.", 1)
	theirs := e.document(other, domain.StatusActive, 0)
	e.passage(theirs, 1, "Remote work", "Another Recruiter's text.", 1)
	if _, err := e.svc().SetPostingDocuments(e.ctx, r, "recruiter", p, []uuid.UUID{linked}); err != nil {
		t.Fatal(err)
	}
	// The review document is linked behind the service's back: retrieval must still skip it.
	e.exec(`INSERT INTO public.job_posting_documents (job_posting_id, document_id) VALUES ($1, $2)`, p, inReview)

	hits, err := e.svc().Search(e.ctx, p, "How many PTO days do I get?", unit(1))
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) == 0 || len(hits) > domain.TopPassages {
		t.Fatalf("hits = %d", len(hits))
	}
	found := map[uuid.UUID]bool{}
	for _, h := range hits {
		found[h.PassageID] = true
		if h.DocumentID != linked {
			t.Fatalf("hit from document %s (%q)", h.DocumentID, h.Content)
		}
	}
	if hits[0].PassageID != near && hits[0].PassageID != pto {
		t.Fatalf("first hit = %q", hits[0].Content)
	}
	if !found[near] || !found[pto] {
		t.Fatalf("the nearest vector or the full-text match is missing: %v", found)
	}
	if hits[0].PassageID == near && hits[0].Similarity < 0.99 {
		t.Fatalf("similarity of the identical vector = %v", hits[0].Similarity)
	}
	// Stopwords only: the full-text query is empty and matches nothing, without an error.
	if _, err := e.svc().Search(e.ctx, p, "Is it?", unit(1)); err != nil {
		t.Fatalf("stopword-only question: %v", err)
	}
	if ok, err := e.svc().HasPostingDocuments(e.ctx, p); err != nil || !ok {
		t.Fatalf("has documents: %v, %v", ok, err)
	}
	if ok, _ := e.svc().HasPostingDocuments(e.ctx, e.posting(r)); ok {
		t.Fatal("a posting without documents has documents")
	}
}
