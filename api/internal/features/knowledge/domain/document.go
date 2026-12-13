// Package domain holds the rules of the Recruiter knowledge base behind reverse questions (KAN-416): the
// document library, passages, retrieval fusion and the gates a reply passes before the interviewer says it.
// spec/SPEC-KAN-416-reverse-questions.md.
package domain

import (
	"time"

	"github.com/google/uuid"
)

// Status is where a document is in its lifecycle. Only active documents answer Candidates; moving a document
// from review to active is the Recruiter's approval.
type Status string

const (
	StatusProcessing Status = "processing"
	StatusReview     Status = "review"
	StatusActive     Status = "active"
	StatusFailed     Status = "failed"
)

// Library limits (spec: Recruiter documents).
const (
	MaxDocuments       = 50
	MaxBytes     int64 = 5 << 20
)

// Failure reasons of a failed document.
const (
	ReasonScanned     = "scanned"
	ReasonEmpty       = "empty"
	ReasonTooLarge    = "too_large"
	ReasonUnsupported = "unsupported"
	ReasonProvider    = "provider_error"
)

// Accepted file types.
const (
	MimePDF      = "application/pdf"
	MimeDOCX     = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	MimeMarkdown = "text/markdown"
	MimeText     = "text/plain"
)

// Supported reports whether the library accepts files of the type.
func Supported(mimeType string) bool {
	switch mimeType {
	case MimePDF, MimeDOCX, MimeMarkdown, MimeText:
		return true
	}
	return false
}

// Document is one file in a Recruiter's library.
type Document struct {
	ID            uuid.UUID  `json:"id"`
	RecruiterID   uuid.UUID  `json:"-"`
	Title         string     `json:"title"`
	FileName      string     `json:"file_name"`
	MimeType      string     `json:"mime_type"`
	SizeBytes     int64      `json:"size_bytes"`
	ObjectKey     string     `json:"-"`
	Status        Status     `json:"status"`
	FailureReason string     `json:"failure_reason,omitempty"`
	ReplacesID    *uuid.UUID `json:"replaces_id,omitempty"`
	PassageCount  int        `json:"passage_count"`
	PostingCount  int        `json:"posting_count"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

// Passage is a stored piece of a document, as the Recruiter reviews it.
type Passage struct {
	ID           uuid.UUID `json:"id"`
	Ordinal      int       `json:"ordinal"`
	SectionTitle string    `json:"section_title"`
	Content      string    `json:"content"`
}
