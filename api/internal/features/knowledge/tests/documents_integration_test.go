//go:build integration

package tests

import (
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/repository"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/google/uuid"
)

func (e *env) repo() *repository.Repository { return repository.NewRepository(e.pool) }

// document inserts a document in the status with n passages and returns its id.
func (e *env) document(recruiter uuid.UUID, status domain.Status, passages int) uuid.UUID {
	e.t.Helper()
	d, err := e.repo().CreateDocument(e.ctx, service.NewDocument{
		RecruiterID: recruiter, Title: "Doc", FileName: "doc.md", MimeType: domain.MimeMarkdown, SizeBytes: 10, ObjectKey: "k-" + uuid.NewString(),
	})
	if err != nil {
		e.t.Fatal(err)
	}
	for i := 1; i <= passages; i++ {
		e.exec(`INSERT INTO public.recruiter_document_passages (document_id, ordinal, content, embedding, embedding_model)
			VALUES ($1, $2, 'passage text', $3::vector, 'm')`, d.ID, i, vectorLiteral(i))
	}
	failure := any(nil)
	if status == domain.StatusFailed {
		failure = domain.ReasonProvider
	}
	e.exec(`UPDATE public.recruiter_documents SET status = $2, failure_reason = $3 WHERE id = $1`, d.ID, string(status), failure)
	return d.ID
}

// posting adds a job posting of the Recruiter; the user cleanup removes it.
func (e *env) posting(recruiter uuid.UUID) uuid.UUID {
	e.t.Helper()
	jd, posting := uuid.New(), uuid.New()
	e.exec(`INSERT INTO public.job_descriptions (id, content_path) VALUES ($1, $2)`, jd, "jd-"+jd.String())
	e.exec(`INSERT INTO public.job_postings (id, jd_id, recruiter_id, title) VALUES ($1, $2, $3, 'Go developer')`, posting, jd, recruiter)
	e.t.Cleanup(func() {
		_, _ = e.pool.Exec(e.ctx, `DELETE FROM public.job_postings WHERE id = $1`, posting)
		_, _ = e.pool.Exec(e.ctx, `DELETE FROM public.job_descriptions WHERE id = $1`, jd)
	})
	return posting
}

func (e *env) count(sql string, args ...any) int {
	e.t.Helper()
	var n int
	if err := e.pool.QueryRow(e.ctx, sql, args...).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

func TestDocuments_ListIsPerRecruiter(t *testing.T) {
	e := newEnv(t)
	mine, theirs := e.user("recruiter"), e.user("recruiter")
	a := e.document(mine, domain.StatusActive, 2)
	e.document(theirs, domain.StatusActive, 1)
	got, err := e.repo().ListDocuments(e.ctx, mine)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].ID != a || got[0].PassageCount != 2 {
		t.Fatalf("list = %+v", got)
	}
	if n, _ := e.repo().CountDocuments(e.ctx, mine); n != 1 {
		t.Fatalf("count = %d", n)
	}
	if _, err := e.repo().GetDocument(e.ctx, theirs, a); !errors.Is(err, domain.ErrDocumentNotFound) {
		t.Fatalf("another Recruiter read it: %v", err)
	}
}

func TestDocuments_ApproveOnlyFromReview(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	processing := e.document(r, domain.StatusProcessing, 0)
	if _, _, err := e.repo().Approve(e.ctx, r, processing); !errors.Is(err, domain.ErrInvalidState) {
		t.Fatalf("approve from processing: %v", err)
	}
	review := e.document(r, domain.StatusReview, 1)
	got, _, err := e.repo().Approve(e.ctx, r, review)
	if err != nil || got.Status != domain.StatusActive {
		t.Fatalf("approve from review: %+v, %v", got, err)
	}
}

func TestDocuments_ApprovingAReplacementMovesLinksAndRetiresTheOld(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	old := e.document(r, domain.StatusActive, 1)
	p := e.posting(r)
	e.exec(`INSERT INTO public.job_posting_documents (job_posting_id, document_id) VALUES ($1, $2)`, p, old)
	repl, err := e.repo().CreateDocument(e.ctx, service.NewDocument{RecruiterID: r, Title: "Doc v2", FileName: "doc.md",
		MimeType: domain.MimeMarkdown, SizeBytes: 10, ObjectKey: "k-" + uuid.NewString(), Replaces: &old})
	if err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE public.recruiter_documents SET status = 'review' WHERE id = $1`, repl.ID)
	_, retired, err := e.repo().Approve(e.ctx, r, repl.ID)
	if err != nil || retired == "" {
		t.Fatalf("retired key %q, err %v", retired, err)
	}
	if e.count(`SELECT count(*) FROM public.job_posting_documents WHERE job_posting_id = $1 AND document_id = $2`, p, repl.ID) != 1 {
		t.Fatal("the posting was not moved to the new version")
	}
	if e.count(`SELECT count(*) FROM public.job_posting_documents WHERE document_id = $1`, old) != 0 {
		t.Fatal("the old version is still linked")
	}
	if e.count(`SELECT count(*) FROM public.recruiter_document_passages WHERE document_id = $1`, old) != 0 {
		t.Fatal("the old version kept its passages")
	}
	if _, err := e.repo().GetDocument(e.ctx, r, old); !errors.Is(err, domain.ErrDocumentNotFound) {
		t.Fatalf("the old version is still visible: %v", err)
	}
}

func TestDocuments_DeleteRemovesPassagesAndLinks(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	d := e.document(r, domain.StatusActive, 3)
	p := e.posting(r)
	e.exec(`INSERT INTO public.job_posting_documents (job_posting_id, document_id) VALUES ($1, $2)`, p, d)
	key, err := e.repo().Delete(e.ctx, r, d)
	if err != nil || key == "" {
		t.Fatalf("key %q, err %v", key, err)
	}
	if e.count(`SELECT count(*) FROM public.recruiter_document_passages WHERE document_id = $1`, d) != 0 ||
		e.count(`SELECT count(*) FROM public.job_posting_documents WHERE document_id = $1`, d) != 0 {
		t.Fatal("passages or links survived")
	}
	if n, _ := e.repo().CountDocuments(e.ctx, r); n != 0 {
		t.Fatalf("a deleted document still counts: %d", n)
	}
	if _, err := e.repo().Delete(e.ctx, r, d); !errors.Is(err, domain.ErrDocumentNotFound) {
		t.Fatalf("second delete: %v", err)
	}
}

func TestDocuments_RetryOnlyAfterAProviderFailure(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	failed := e.document(r, domain.StatusFailed, 0)
	got, err := e.repo().Retry(e.ctx, r, failed)
	if err != nil || got.Status != domain.StatusProcessing || got.FailureReason != "" {
		t.Fatalf("retry: %+v, %v", got, err)
	}
	active := e.document(r, domain.StatusActive, 1)
	if _, err := e.repo().Retry(e.ctx, r, active); !errors.Is(err, domain.ErrInvalidState) {
		t.Fatalf("retry an active document: %v", err)
	}
}

func TestDocuments_PassagesInOrder(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	d := e.document(r, domain.StatusReview, 3)
	got, err := e.repo().ListPassages(e.ctx, d)
	if err != nil || len(got) != 3 || got[0].Ordinal != 1 || got[2].Ordinal != 3 {
		t.Fatalf("passages %+v, %v", got, err)
	}
}
