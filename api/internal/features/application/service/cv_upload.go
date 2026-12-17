package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// cvPolicy is the presigned CV upload; the messages match the multipart Apply.
var cvPolicy = uploadgrant.Policy{
	Purpose:      uploadgrant.PurposeApplicationCV,
	MaxBytes:     domain.MaxCVBytes,
	ContentTypes: []string{cvContentType},
	TooLarge:     apperror.New(apperror.CodeValidation, "Choose a PDF up to 5 MB."),
	Invalid:      apperror.New(apperror.CodeValidation, "Choose a valid PDF up to 5 MB."),
	Unavailable:  apperror.New(apperror.CodeValidation, "This CV upload was not found or was already used. Upload the CV again."),
}

// SetUploads installs the shared upload flow behind the presigned CV upload.
func (s *Service) SetUploads(uploads uploadgrant.Uploads) { s.uploads = uploads }

// CreateCVUpload issues a presigned PUT for the Candidate's CV. A posting whose intake is not open is
// refused first, so nothing is uploaded for it.
func (s *Service) CreateCVUpload(ctx context.Context, candidateID uuid.UUID, role string, postingID uuid.UUID, input uploadgrant.TicketRequest) (uploadgrant.Ticket, error) {
	if role != candidateRole {
		return uploadgrant.Ticket{}, apperror.New(apperror.CodeForbidden, "only candidates can apply to job postings")
	}
	repository, _, err := s.applyDependencies()
	if err != nil {
		return uploadgrant.Ticket{}, err
	}
	if s.uploads == nil {
		return uploadgrant.Ticket{}, apperror.New(apperror.CodeInternal, "CV uploads are not configured")
	}
	if err := repository.CheckIntakeFunded(ctx, postingID); err != nil {
		return uploadgrant.Ticket{}, err
	}
	return s.uploads.Create(ctx, candidateID, cvPolicy, input)
}

// ApplyWithUpload takes the uploaded CV and applies with it: Apply checks the PDF again, stores it under
// a new key and inserts the Application.
func (s *Service) ApplyWithUpload(ctx context.Context, candidateID uuid.UUID, role string, postingID, uploadID uuid.UUID) (domain.Submission, error) {
	if role != candidateRole {
		return domain.Submission{}, apperror.New(apperror.CodeForbidden, "only candidates can apply to job postings")
	}
	if s.uploads == nil {
		return domain.Submission{}, apperror.New(apperror.CodeInternal, "CV uploads are not configured")
	}
	upload, err := s.uploads.Take(ctx, candidateID, cvPolicy, uploadID)
	if err != nil {
		return domain.Submission{}, err
	}
	return s.Apply(ctx, candidateID, role, postingID, upload.Data)
}
