package service

import (
	"context"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// documentPolicy is the presigned document upload; the errors match the multipart Upload.
var documentPolicy = uploadgrant.Policy{
	Purpose:      uploadgrant.PurposeKnowledgeDocument,
	MaxBytes:     domain.MaxBytes,
	ContentTypes: []string{domain.MimePDF, domain.MimeDOCX, domain.MimeMarkdown, domain.MimeText},
	TooLarge:     domain.ErrFileTooLarge,
	Invalid:      domain.ErrUnsupportedType,
	Unavailable:  apperror.New(apperror.CodeValidation, "This upload was not found or was already used. Upload the document again."),
}

// SetUploads installs the shared upload flow behind the presigned document upload.
func (s *Service) SetUploads(uploads uploadgrant.Uploads) { s.uploads = uploads }

// CreateUpload issues a presigned PUT for one library document of the declared type and size.
func (s *Service) CreateUpload(ctx context.Context, recruiterID uuid.UUID, role string, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	if role != recruiterRole {
		return uploadgrant.Ticket{}, domain.ErrForbidden
	}
	if input.SizeBytes == 0 {
		return uploadgrant.Ticket{}, domain.ErrEmptyFile
	}
	if s.uploads == nil {
		return uploadgrant.Ticket{}, apperror.New(apperror.CodeInternal, "document uploads are not configured")
	}
	return s.uploads.Create(ctx, recruiterID, documentPolicy, input)
}

// UploadStaged takes the uploaded file and adds it like Upload does. in carries everything but the
// bytes; its MimeType (from the file name) must be the type the file was uploaded as.
func (s *Service) UploadStaged(ctx context.Context, recruiterID uuid.UUID, role string, id uuid.UUID, in Upload) (domain.Document, error) {
	if role != recruiterRole {
		return domain.Document{}, domain.ErrForbidden
	}
	if s.uploads == nil {
		return domain.Document{}, apperror.New(apperror.CodeInternal, "document uploads are not configured")
	}
	upload, err := s.uploads.Take(ctx, recruiterID, documentPolicy, id)
	if err != nil {
		return domain.Document{}, err
	}
	if !strings.EqualFold(upload.ContentType, in.MimeType) {
		return domain.Document{}, domain.ErrUnsupportedType
	}
	in.Data = upload.Data
	return s.Upload(ctx, recruiterID, role, in)
}
