package service

import (
	"context"
	"io"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant/uploadgranttest"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type grantRepo struct {
	owners   map[uuid.UUID]uuid.UUID
	consumed map[uuid.UUID]bool
	profiles int
	refuse   bool
}

func (r *grantRepo) GetProfile(context.Context, uuid.UUID, uuid.UUID) (domain.RoleProfile, error) {
	return domain.RoleProfile{}, nil
}
func (r *grantRepo) RecordUpload(_ context.Context, user, key uuid.UUID) error {
	r.owners[key] = user
	return nil
}

// CreatePDFProfile mirrors the repository: owner match and single use, claimed with the insert.
func (r *grantRepo) CreatePDFProfile(_ context.Context, user uuid.UUID, _, key string) (domain.RoleProfile, error) {
	id := uuid.MustParse(key)
	if r.refuse {
		return domain.RoleProfile{}, uploadgrant.ErrUnavailable
	}
	if owner, ok := r.owners[id]; !ok || owner != user || r.consumed[id] {
		return domain.RoleProfile{}, uploadgrant.ErrUnavailable
	}
	r.consumed[id] = true
	r.profiles++
	return domain.RoleProfile{ID: uuid.New()}, nil
}

// grantStore keeps what Complete stores; the staging side is the fake upload flow.
type grantStore struct {
	storage.Store
	stored  map[string][]byte
	deleted []string
}

func (s *grantStore) Upload(_ context.Context, body io.ReadSeeker, _ string) (string, error) {
	data, err := io.ReadAll(body)
	if err != nil {
		return "", err
	}
	key := uuid.NewString()
	s.stored[key] = data
	return key, nil
}
func (s *grantStore) Delete(_ context.Context, key string) error {
	s.deleted = append(s.deleted, key)
	delete(s.stored, key)
	return nil
}

type textParser struct{}

func (textParser) Parse(context.Context, []byte) (string, error) { return "parsed text", nil }

func TestCompleteRequiresOwnUnusedUpload(t *testing.T) {
	ctx := context.Background()
	repo := &grantRepo{owners: map[uuid.UUID]uuid.UUID{}, consumed: map[uuid.UUID]bool{}}
	store, uploads := &grantStore{stored: map[string][]byte{}}, uploadgranttest.New()
	app := NewRoleProfileDocumentApplication(repo, store, uploads, textParser{})
	owner, other := uuid.New(), uuid.New()
	ticket, err := app.Create(ctx, owner, "candidate", UploadRequest{FileName: "cv.pdf", SizeBytes: 100, ContentType: "application/pdf"})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, "application/pdf", []byte("%PDF-1.4 body"))

	_, err = app.Complete(ctx, other, "candidate", ticket.UploadID)
	assertCode(t, err, apperror.CodeInvalidPDF)
	if _, err = app.Complete(ctx, owner, "candidate", ticket.UploadID); err != nil {
		t.Fatal(err)
	}
	_, err = app.Complete(ctx, owner, "candidate", ticket.UploadID)
	assertCode(t, err, apperror.CodeInvalidPDF)
	_, err = app.Complete(ctx, owner, "candidate", uuid.New())
	assertCode(t, err, apperror.CodeInvalidPDF)
	if repo.profiles != 1 {
		t.Fatalf("profiles created = %d, want 1", repo.profiles)
	}
	if len(store.stored) != 1 {
		t.Fatalf("stored PDFs = %d, want 1", len(store.stored))
	}
	for key := range store.stored {
		if key == ticket.UploadID.String() {
			t.Fatal("the staging key must not be kept as the document")
		}
	}
}

// A refused profile insert must not leave the stored PDF behind.
func TestCompleteDeletesTheStoredPDFWhenTheProfileIsRefused(t *testing.T) {
	ctx := context.Background()
	repo := &grantRepo{owners: map[uuid.UUID]uuid.UUID{}, consumed: map[uuid.UUID]bool{}, refuse: true}
	store, uploads := &grantStore{stored: map[string][]byte{}}, uploadgranttest.New()
	app := NewRoleProfileDocumentApplication(repo, store, uploads, textParser{})
	owner := uuid.New()
	ticket, err := app.Create(ctx, owner, "candidate", UploadRequest{FileName: "jd.pdf", SizeBytes: 13, ContentType: "application/pdf"})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, "application/pdf", []byte("%PDF-1.4 body"))
	_, err = app.Complete(ctx, owner, "candidate", ticket.UploadID)
	assertCode(t, err, apperror.CodeInvalidPDF)
	if len(store.stored) != 0 || len(store.deleted) != 1 {
		t.Fatalf("stored = %d, deleted = %d", len(store.stored), len(store.deleted))
	}
}

func TestCreateRefusesOversizeAndBadNames(t *testing.T) {
	app := NewRoleProfileDocumentApplication(nil, nil, uploadgranttest.New(), nil)
	ctx := context.Background()
	_, err := app.Create(ctx, uuid.New(), "candidate", UploadRequest{FileName: "jd.pdf", SizeBytes: MaxPDFBytes + 1, ContentType: "application/pdf"})
	assertCode(t, err, apperror.CodePDFTooLarge)
	_, err = app.Create(ctx, uuid.New(), "candidate", UploadRequest{FileName: "jd.png", SizeBytes: 10, ContentType: "application/pdf"})
	assertCode(t, err, apperror.CodeInvalidPDF)
	_, err = app.Create(ctx, uuid.New(), "candidate", UploadRequest{FileName: "jd.pdf", SizeBytes: 10, ContentType: "image/png"})
	assertCode(t, err, apperror.CodeInvalidPDF)
}
