package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant/uploadgranttest"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// A presigned document upload ends in the same checks and storage as the multipart Upload.
func TestUploadStagedStoresTheVerifiedFile(t *testing.T) {
	ctx := context.Background()
	s, repo, store := newTestService()
	uploads := uploadgranttest.New()
	s.SetUploads(uploads)
	recruiter := uuid.New()

	ticket, err := s.CreateUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: domain.MimeMarkdown, SizeBytes: 7})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, domain.MimeMarkdown, []byte("# Rules"))
	in := Upload{Title: "Handbook", FileName: "handbook.md", MimeType: domain.MimeMarkdown}

	if _, err := s.UploadStaged(ctx, uuid.New(), "recruiter", ticket.UploadID, in); codeOf(err) != apperror.CodeValidation {
		t.Fatalf("another Recruiter's upload: %v", err)
	}
	if _, err := s.UploadStaged(ctx, recruiter, "recruiter", ticket.UploadID, in); err != nil {
		t.Fatal(err)
	}
	if len(store.uploaded) != 1 || string(store.uploaded[0]) != "# Rules" || len(repo.created) != 1 {
		t.Fatalf("stored = %d, created = %d", len(store.uploaded), len(repo.created))
	}
	if _, err := s.UploadStaged(ctx, recruiter, "recruiter", ticket.UploadID, in); codeOf(err) != apperror.CodeValidation {
		t.Fatalf("reused upload: %v", err)
	}
}

func TestUploadStagedKeepsTheDocumentChecks(t *testing.T) {
	ctx := context.Background()
	s, _, store := newTestService()
	uploads := uploadgranttest.New()
	s.SetUploads(uploads)
	recruiter := uuid.New()

	if _, err := s.CreateUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: domain.MimePDF, SizeBytes: domain.MaxBytes + 1}); codeOf(err) != apperror.CodeKnowledgeFileTooLarge {
		t.Fatalf("oversize: %v", err)
	}
	if _, err := s.CreateUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: domain.MimePDF, SizeBytes: 0}); codeOf(err) != apperror.CodeValidation {
		t.Fatalf("empty: %v", err)
	}
	if _, err := s.CreateUpload(ctx, recruiter, "candidate", uploadgrant.TicketRequest{ContentType: domain.MimePDF, SizeBytes: 1}); codeOf(err) != apperror.CodeForbidden {
		t.Fatalf("candidate: %v", err)
	}
	// The stored type must be the type the file name declares.
	ticket, err := s.CreateUpload(ctx, recruiter, "recruiter", uploadgrant.TicketRequest{ContentType: domain.MimeText, SizeBytes: 4})
	if err != nil {
		t.Fatal(err)
	}
	uploads.Put(ticket.UploadID, domain.MimeText, []byte("text"))
	in := Upload{Title: "Handbook", FileName: "handbook.pdf", MimeType: domain.MimePDF}
	if _, err := s.UploadStaged(ctx, recruiter, "recruiter", ticket.UploadID, in); codeOf(err) != apperror.CodeKnowledgeUnsupportedType {
		t.Fatalf("mismatched type: %v", err)
	}
	if len(store.uploaded) != 0 {
		t.Fatal("a refused file was stored")
	}
}
