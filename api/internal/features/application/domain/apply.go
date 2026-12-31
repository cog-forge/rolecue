package domain

import (
	"bytes"
	"time"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// MaxCVBytes is the CV size limit: the same 5 MB as the JD PDF.
const MaxCVBytes int64 = 5 << 20

// cvSignature is the prefix every PDF starts with.
var cvSignature = []byte("%PDF-")

// ErrAlreadyApplied is returned when the Candidate already has an Application to the posting.
var ErrAlreadyApplied = apperror.New(apperror.CodeAlreadyApplied, "you have already applied to this job posting")

// ErrJobPostingNotFound is the answer for a posting the Candidate cannot apply to because it is not
// visible to them (not open, or its Recruiter is locked).
var ErrJobPostingNotFound = apperror.New(apperror.CodeJobPostingNotFound, "job posting not found")

// Submission is the Application a Candidate gets when the CV is accepted. The CV storage key never
// leaves the service.
type Submission struct {
	ID           uuid.UUID         `json:"id"`
	JobPostingID uuid.UUID         `json:"job_posting_id"`
	Status       ApplicationStatus `json:"status"`
	CreatedAt    time.Time         `json:"created_at"`
	// CVWarning says the file does not read like a CV. The application is stored all the same.
	CVWarning bool `json:"cv_warning,omitempty"`
}

// The CV is the request's file (the multipart part "file", or the upload behind cv_upload_id).
var (
	ErrCVTooLarge = apperror.Invalid("Choose a PDF up to 5 MB.",
		apperror.FieldIssue{Field: "file", Reason: apperror.ReasonTooLarge, Params: map[string]int{"max_mb": int(MaxCVBytes >> 20)}})
	ErrCVInvalid     = apperror.Invalid("Choose a valid PDF up to 5 MB.", apperror.Field("file", apperror.ReasonInvalid))
	ErrCVUnavailable = apperror.Invalid("This CV upload was not found or was already used. Upload the CV again.",
		apperror.Field("file", apperror.ReasonUnavailable))
)

// ValidateCV checks the uploaded bytes: a non-empty PDF of at most MaxCVBytes. Every failure is a
// validation error, and nothing is stored before this passes.
func ValidateCV(data []byte) error {
	if int64(len(data)) > MaxCVBytes {
		return ErrCVTooLarge
	}
	if len(data) == 0 || !bytes.HasPrefix(data, cvSignature) {
		return ErrCVInvalid
	}
	return nil
}
