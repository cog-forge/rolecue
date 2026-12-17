package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// documentPolicy is the presigned JD PDF upload; the messages match the multipart UploadDocument.
var documentPolicy = uploadgrant.Policy{
	Purpose:      uploadgrant.PurposeJobPostingPDF,
	MaxBytes:     MaxPDFBytes,
	ContentTypes: []string{pdfContentType},
	TooLarge:     apperror.New(apperror.CodePDFTooLarge, "Choose a PDF up to 5 MB."),
	Invalid:      apperror.New(apperror.CodeInvalidPDF, "Choose a valid PDF up to 5 MB."),
	Unavailable:  uploadgrant.ErrUnavailable,
}

// SetUploads installs the shared upload flow behind the presigned JD PDF upload.
func (s *Service) SetUploads(uploads uploadgrant.Uploads) { s.uploads = uploads }

// CreateDocumentUpload issues a presigned PUT for a JD PDF of the declared size.
func (s *Service) CreateDocumentUpload(ctx context.Context, recruiterID uuid.UUID, role string, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	if err := requireRecruiter(role); err != nil {
		return uploadgrant.Ticket{}, err
	}
	if s.uploads == nil {
		return uploadgrant.Ticket{}, apperror.New(apperror.CodeInternal, "document uploads are not configured")
	}
	return s.uploads.Create(ctx, recruiterID, documentPolicy, input)
}

// CompleteDocumentUpload takes the uploaded PDF and runs it through UploadDocument, which parses it and
// stores it under a new key. The answer is the one the multipart upload gives.
func (s *Service) CompleteDocumentUpload(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID) (domain.Document, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.Document{}, err
	}
	if s.uploads == nil {
		return domain.Document{}, apperror.New(apperror.CodeInternal, "document uploads are not configured")
	}
	upload, err := s.uploads.Take(ctx, recruiterID, documentPolicy, id)
	if err != nil {
		return domain.Document{}, err
	}
	return s.UploadDocument(ctx, recruiterID, role, upload.Data)
}
