package service

import (
	"context"
	"errors"
	"io"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeStore struct {
	uploaded [][]byte
	deleted  []string
	err      error
}

func (s *fakeStore) Upload(_ context.Context, body io.ReadSeeker, _ string) (string, error) {
	if s.err != nil {
		return "", s.err
	}
	data, _ := io.ReadAll(body)
	s.uploaded = append(s.uploaded, data)
	return "knowledge/key-" + uuid.NewString(), nil
}

func (s *fakeStore) Delete(_ context.Context, key string) error {
	s.deleted = append(s.deleted, key)
	return nil
}

// fakeRepo implements the library methods the tests use; the embedded interface panics on any other.
type fakeRepo struct {
	Repository
	count      int
	created    []NewDocument
	createErr  error
	docs       map[uuid.UUID]domain.Document
	deletedKey string
	retiredKey string
}

func (r *fakeRepo) CountDocuments(context.Context, uuid.UUID) (int, error) { return r.count, nil }
func (r *fakeRepo) CreateDocument(_ context.Context, d NewDocument) (domain.Document, error) {
	if r.createErr != nil {
		return domain.Document{}, r.createErr
	}
	r.created = append(r.created, d)
	return domain.Document{ID: uuid.New(), RecruiterID: d.RecruiterID, Title: d.Title, Status: domain.StatusProcessing, ObjectKey: d.ObjectKey}, nil
}
func (r *fakeRepo) ListDocuments(context.Context, uuid.UUID) ([]domain.Document, error) {
	return nil, nil
}
func (r *fakeRepo) GetDocument(_ context.Context, recruiterID, id uuid.UUID) (domain.Document, error) {
	d, ok := r.docs[id]
	if !ok || d.RecruiterID != recruiterID {
		return domain.Document{}, domain.ErrDocumentNotFound
	}
	return d, nil
}
func (r *fakeRepo) ListPassages(context.Context, uuid.UUID) ([]domain.Passage, error) {
	return nil, nil
}
func (r *fakeRepo) Approve(context.Context, uuid.UUID, uuid.UUID) (domain.Document, string, error) {
	return domain.Document{Status: domain.StatusActive}, r.retiredKey, nil
}
func (r *fakeRepo) Retry(context.Context, uuid.UUID, uuid.UUID) (domain.Document, error) {
	return domain.Document{}, nil
}
func (r *fakeRepo) Delete(context.Context, uuid.UUID, uuid.UUID) (string, error) {
	return r.deletedKey, nil
}

func newTestService() (*Service, *fakeRepo, *fakeStore) {
	repo, store := &fakeRepo{docs: map[uuid.UUID]domain.Document{}}, &fakeStore{}
	return NewService(repo, store), repo, store
}

func upload(data string) Upload {
	return Upload{Title: "Handbook", FileName: "handbook.md", MimeType: domain.MimeMarkdown, Data: []byte(data)}
}

func codeOf(err error) apperror.Code {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return appErr.Code
	}
	return ""
}

func TestUpload_RejectsNonRecruiter(t *testing.T) {
	s, _, store := newTestService()
	if _, err := s.Upload(context.Background(), uuid.New(), "candidate", upload("x")); codeOf(err) != apperror.CodeForbidden {
		t.Fatalf("err = %v", err)
	}
	if len(store.uploaded) != 0 {
		t.Fatal("a Candidate's file was stored")
	}
}

func TestUpload_TooLargeAndUnsupported(t *testing.T) {
	s, _, _ := newTestService()
	big := upload("")
	big.Data = make([]byte, domain.MaxBytes+1)
	if _, err := s.Upload(context.Background(), uuid.New(), "recruiter", big); codeOf(err) != apperror.CodeKnowledgeFileTooLarge {
		t.Fatalf("over 5 MB: %v", err)
	}
	png := upload("x")
	png.MimeType = "image/png"
	if _, err := s.Upload(context.Background(), uuid.New(), "recruiter", png); codeOf(err) != apperror.CodeKnowledgeUnsupportedType {
		t.Fatalf("png: %v", err)
	}
	empty := upload("")
	if _, err := s.Upload(context.Background(), uuid.New(), "recruiter", empty); codeOf(err) != apperror.CodeValidation {
		t.Fatalf("empty file: %v", err)
	}
}

func TestUpload_LimitReached(t *testing.T) {
	s, repo, store := newTestService()
	repo.count = domain.MaxDocuments
	if _, err := s.Upload(context.Background(), uuid.New(), "recruiter", upload("x")); codeOf(err) != apperror.CodeKnowledgeLimitReached {
		t.Fatalf("51st: %v", err)
	}
	if len(store.uploaded) != 0 {
		t.Fatal("stored over the limit")
	}
}

func TestUpload_ReplacementIsAllowedAtTheLimit(t *testing.T) {
	s, repo, _ := newTestService()
	recruiter, old := uuid.New(), uuid.New()
	repo.count = domain.MaxDocuments
	repo.docs[old] = domain.Document{ID: old, RecruiterID: recruiter, Status: domain.StatusActive}
	in := upload("new version")
	in.Replaces = &old
	if _, err := s.Upload(context.Background(), recruiter, "recruiter", in); err != nil {
		t.Fatal(err)
	}
	if got := repo.created[0].Replaces; got == nil || *got != old {
		t.Fatalf("replaces = %v", got)
	}
}

func TestUpload_ReplacingAnotherRecruitersDocumentIsNotFound(t *testing.T) {
	s, repo, _ := newTestService()
	old := uuid.New()
	repo.docs[old] = domain.Document{ID: old, RecruiterID: uuid.New(), Status: domain.StatusActive}
	in := upload("x")
	in.Replaces = &old
	if _, err := s.Upload(context.Background(), uuid.New(), "recruiter", in); codeOf(err) != apperror.CodeKnowledgeDocumentNotFound {
		t.Fatalf("err = %v", err)
	}
}

func TestUpload_StoresObjectThenRow(t *testing.T) {
	s, repo, store := newTestService()
	doc, err := s.Upload(context.Background(), uuid.New(), "recruiter", Upload{FileName: "Team handbook.md", MimeType: domain.MimeMarkdown, Data: []byte("# A\n\nText.")})
	if err != nil {
		t.Fatal(err)
	}
	if len(store.uploaded) != 1 || string(store.uploaded[0]) != "# A\n\nText." || doc.Status != domain.StatusProcessing {
		t.Fatalf("stored %d, status %s", len(store.uploaded), doc.Status)
	}
	if got := repo.created[0]; got.Title != "Team handbook" || got.SizeBytes != 10 || got.ObjectKey == "" {
		t.Fatalf("created %+v", got)
	}
}

func TestUpload_RowFailureRemovesTheObject(t *testing.T) {
	s, repo, store := newTestService()
	repo.createErr = errors.New("db down")
	if _, err := s.Upload(context.Background(), uuid.New(), "recruiter", upload("x")); err == nil {
		t.Fatal("no error")
	}
	if len(store.deleted) != 1 {
		t.Fatalf("orphan object left: deleted %v", store.deleted)
	}
}

func TestDelete_RemovesTheObjectAfterTheRow(t *testing.T) {
	s, repo, store := newTestService()
	repo.deletedKey = "knowledge/k1"
	if err := s.Delete(context.Background(), uuid.New(), "recruiter", uuid.New()); err != nil {
		t.Fatal(err)
	}
	if len(store.deleted) != 1 || store.deleted[0] != "knowledge/k1" {
		t.Fatalf("deleted %v", store.deleted)
	}
}

func TestApprove_RejectsNonRecruiter(t *testing.T) {
	s, _, _ := newTestService()
	if _, err := s.Approve(context.Background(), uuid.New(), "admin", uuid.New()); codeOf(err) != apperror.CodeForbidden {
		t.Fatalf("err = %v", err)
	}
}

func TestApprove_RemovesTheReplacedObject(t *testing.T) {
	s, repo, store := newTestService()
	repo.retiredKey = "knowledge/old"
	if _, err := s.Approve(context.Background(), uuid.New(), "recruiter", uuid.New()); err != nil {
		t.Fatal(err)
	}
	if len(store.deleted) != 1 || store.deleted[0] != "knowledge/old" {
		t.Fatalf("deleted %v", store.deleted)
	}
}
