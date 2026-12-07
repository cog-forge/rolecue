// Package domain holds the AI analysis of a recruitment recording: the observable events (a phone, paper
// notes, leaving the frame and so on) a model reports for a Recruiter who asked for it. The events are
// observations for the Recruiter to review, never a verdict: nothing here changes an Application.
package domain

import (
	"time"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Status is where an analysis is: queued by the Recruiter's request, running at the provider, then
// succeeded or failed.
type AnalysisStatus string

const (
	StatusQueued    AnalysisStatus = "queued"
	StatusRunning   AnalysisStatus = "running"
	StatusSucceeded AnalysisStatus = "succeeded"
	StatusFailed    AnalysisStatus = "failed"
)

// InFlight reports whether the System Handler still has work on the analysis.
func (s AnalysisStatus) InFlight() bool { return s == StatusQueued || s == StatusRunning }

// EventType is what the model saw. The labels describe an observation only; LOOKING_AWAY is a sustained
// change of head direction, not evidence of reading. Other holds any label the model invented, so the
// list the Recruiter sees never carries text the product did not define.
type AnalysisEventType string

const (
	EventPhoneUsage          AnalysisEventType = "PHONE_USAGE"
	EventDocumentUsage       AnalysisEventType = "DOCUMENT_USAGE"
	EventParticipantAbsent   AnalysisEventType = "PARTICIPANT_ABSENT"
	EventExternalInteraction AnalysisEventType = "EXTERNAL_INTERACTION"
	EventCameraObstructed    AnalysisEventType = "CAMERA_OBSTRUCTED"
	EventLookingAway         AnalysisEventType = "LOOKING_AWAY"
	EventOther               AnalysisEventType = "OTHER"
)

// EventTypes lists the labels the analyzer is asked to use.
var EventTypes = []AnalysisEventType{
	EventPhoneUsage, EventDocumentUsage, EventParticipantAbsent,
	EventExternalInteraction, EventCameraObstructed, EventLookingAway,
}

// ParseEventType maps the model's label to a known one, or EventOther.
func ParseEventType(label string) AnalysisEventType {
	for _, t := range EventTypes {
		if string(t) == label {
			return t
		}
	}
	return EventOther
}

// Limits of what is stored and shown. The model's text is untrusted: it is cleaned and capped like any text
// that came from a model.
const (
	MaxEvents           = 200
	MaxSummaryRunes     = 2000
	MaxDescriptionRunes = 400
	MaxEvidenceRunes    = 600
	// MaxAttempts is how many times a Recruiter may start an analysis of one Application. A failure is
	// asked for again by the Recruiter, never retried on its own.
	MaxAttempts = 3
)

// Event is one observation with where it happens in the recording. Times are milliseconds from the start of
// the video; nil when the model could not tell.
type AnalysisEvent struct {
	Type        AnalysisEventType `json:"type" enums:"PHONE_USAGE,DOCUMENT_USAGE,PARTICIPANT_ABSENT,EXTERNAL_INTERACTION,CAMERA_OBSTRUCTED,LOOKING_AWAY,OTHER"`
	StartMs     *int64            `json:"start_ms"`
	EndMs       *int64            `json:"end_ms"`
	Description string            `json:"description"`
	Evidence    string            `json:"evidence"`
}

// Usage is what the provider billed for the analysis; it is kept for the operator, not shown to a Recruiter.
type Usage struct {
	VideoSeconds           float64 `json:"video_seconds"`
	ContextualizationToken int64   `json:"contextualization_tokens"`
	InputTokens            int64   `json:"input_tokens"`
	OutputTokens           int64   `json:"output_tokens"`
}

// FailureReason says why an analysis failed, in words the UI can map. Provider text never reaches a
// Recruiter.
type AnalysisFailureReason string

const (
	// FailedRecording means the recording could not be read or sent (missing, changed, unreachable).
	FailedRecording AnalysisFailureReason = "recording"
	// FailedProvider means the provider refused or failed the analysis.
	FailedProvider AnalysisFailureReason = "provider"
	// FailedTimeout means the provider did not finish within the time allowed.
	FailedTimeout AnalysisFailureReason = "timeout"
)

// Analysis is the analysis as a Recruiter sees it. Summary and Events are model output; Events is [] and
// never null while Summary is set.
type Analysis struct {
	Status        AnalysisStatus         `json:"status" enums:"queued,running,succeeded,failed"`
	Attempts      int                    `json:"attempts"`
	MaxAttempts   int                    `json:"max_attempts"`
	Summary       *string                `json:"summary"`
	Events        []AnalysisEvent        `json:"events"`
	FailureReason *AnalysisFailureReason `json:"failure_reason" enums:"recording,provider,timeout"`
	RequestedAt   time.Time              `json:"requested_at"`
	FinishedAt    *time.Time             `json:"finished_at"`
}

// State is what the Recruiter's page reads: whether the feature is on, and the analysis if one was asked for.
type AnalysisState struct {
	Available bool      `json:"available"`
	Analysis  *Analysis `json:"analysis"`
}

// Stored is a row of the analysis table as the System Handler works with it.
type Stored struct {
	ApplicationID uuid.UUID
	InterviewID   uuid.UUID
	Status        AnalysisStatus
	RequestedBy   uuid.UUID
	Attempts      int
	OperationURL  string
	Summary       *string
	Events        []AnalysisEvent
	Usage         *Usage
	FailureReason *AnalysisFailureReason
	RequestedAt   time.Time
	StartedAt     *time.Time
	FinishedAt    *time.Time
}

// View turns a stored row into what the Recruiter sees.
func (s Stored) View() Analysis {
	events := s.Events
	if events == nil {
		events = []AnalysisEvent{}
	}
	return Analysis{
		Status: s.Status, Attempts: s.Attempts, MaxAttempts: MaxAttempts, Summary: s.Summary, Events: events,
		FailureReason: s.FailureReason, RequestedAt: s.RequestedAt, FinishedAt: s.FinishedAt,
	}
}

var (
	ErrApplicationNotFound = apperror.New(apperror.CodeApplicationNotFound, "application not found")
	ErrUnavailable         = apperror.New(apperror.CodeVideoAnalysisUnavailable, "video analysis is not available")
	ErrNoRecording         = apperror.New(apperror.CodeVideoAnalysisNoRecording,
		"the interview has no ready recording to analyse")
	ErrAttemptsExceeded = apperror.New(apperror.CodeVideoAnalysisAttempts,
		"this recording has used all of its analysis attempts")
)
