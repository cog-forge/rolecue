package service

import (
	"bytes"
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant/uploadgranttest"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func cvUploadService(t *testing.T) (*Service, *applyRepository, *applyCVStore, *uploadgranttest.Uploads) {
	t.Helper()
	repo, store, uploads := newApplyRepository(), newApplyCVStore(), uploadgranttest.New()
	repo.submission = domain.Submission{ID: uuid.New(), JobPostingID: postingID, Status: domain.StatusPending}
	svc := applyService(t, repo, store)
	svc.SetUploads(uploads)
	return svc, repo, store, uploads
}

// A presigned CV upload ends in the same checks, storage and insert as the multipart Apply.
func TestApplyWithUploadStoresTheVerifiedCV(t *testing.T) {
	ctx := context.Background()
	svc, repo, store, uploads := cvUploadService(t)
	ticket, err := svc.CreateCVUpload(ctx, candidateID, candidateRole, postingID, uploadgrant.TicketRequest{ContentType: cvContentType, SizeBytes: int64(len(validCV()))})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, cvContentType, validCV())

	_, err = svc.ApplyWithUpload(ctx, uuid.New(), candidateRole, postingID, ticket.UploadID, false)
	if !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("another Candidate's upload: %v, want VALIDATION_ERROR", err)
	}
	got, err := svc.ApplyWithUpload(ctx, candidateID, candidateRole, postingID, ticket.UploadID, false)
	if err != nil || got != repo.submission {
		t.Fatalf("ApplyWithUpload() = %+v, %v", got, err)
	}
	if stored := store.objects[repo.insertedKey]; !bytes.Equal(stored, validCV()) || repo.insertedKey == ticket.UploadID.String() {
		t.Fatal("the verified CV must be stored under a new key")
	}
	if _, err := svc.ApplyWithUpload(ctx, candidateID, candidateRole, postingID, ticket.UploadID, false); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("reused upload: %v, want VALIDATION_ERROR", err)
	}
}

func TestCVUploadKeepsTheCVChecks(t *testing.T) {
	ctx := context.Background()
	svc, repo, store, uploads := cvUploadService(t)

	_, err := svc.CreateCVUpload(ctx, candidateID, candidateRole, postingID, uploadgrant.TicketRequest{ContentType: cvContentType, SizeBytes: domain.MaxCVBytes + 1})
	if !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("oversize: %v", err)
	}
	_, err = svc.CreateCVUpload(ctx, candidateID, "recruiter", postingID, uploadgrant.TicketRequest{ContentType: cvContentType, SizeBytes: 10})
	if !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Fatalf("recruiter: %v", err)
	}
	repo.checkErr = domain.ErrIntakeNotOpen
	if _, err = svc.CreateCVUpload(ctx, candidateID, candidateRole, postingID, uploadgrant.TicketRequest{ContentType: cvContentType, SizeBytes: 10}); !apperror.IsCode(err, apperror.CodeIntakeNotOpen) {
		t.Fatalf("closed intake must refuse before any upload: %v", err)
	}
	repo.checkErr = nil

	ticket, err := svc.CreateCVUpload(ctx, candidateID, candidateRole, postingID, uploadgrant.TicketRequest{ContentType: cvContentType, SizeBytes: 5})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, cvContentType, []byte("hello")) // declared a PDF, is not one
	if _, err := svc.ApplyWithUpload(ctx, candidateID, candidateRole, postingID, ticket.UploadID, false); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("not a PDF: %v", err)
	}
	if store.uploads != 0 || repo.insertCalls != 0 {
		t.Fatalf("uploads=%d inserts=%d, want none", store.uploads, repo.insertCalls)
	}
}
