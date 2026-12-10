// Package service analyses the recording of a recruitment interview, only when the owning Recruiter asks. The
// request queues the work; the System Handler sends the recording to the analyzer and polls it. What comes
// back is a list of observations for the Recruiter to review: it never changes an Application, and the
// Candidate never sees it.
package service

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/contentunderstanding"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const (
	recruiterRole = "recruiter"
	// SourceLinkTTL is how long the analyzer may use the read link of the recording. It fetches the video when
	// the analysis starts, so an hour is generous; the link is never stored or shown.
	SourceLinkTTL = time.Hour
	// DefaultTimeout is how long a started analysis may run before it is failed: a long interview takes about
	// half its length at the provider, so an hour and a half is far beyond any normal one.
	DefaultTimeout = 90 * time.Minute
	// DefaultQueueTimeout is how long a request may wait for the recording or the provider to accept it before
	// it is failed, so a broken setup ends in a message instead of a spinner.
	DefaultQueueTimeout = 15 * time.Minute
	// batchSize bounds the analyses one pass looks at; the next pass takes the rest.
	batchSize = 20
)

// Target is the Application as an analysis reads it, found only through a posting the Recruiter owns.
type Target struct {
	// InterviewID is nil when the Application has no interview session.
	InterviewID    *uuid.UUID
	Completed      bool
	RecordingReady bool
}

// Repository is the persistence contract.
type Repository interface {
	// Target returns domain.ErrApplicationNotFound for a missing Application, one that is not on the posting,
	// and a posting that is not the Recruiter's.
	Target(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (Target, error)
	Get(ctx context.Context, applicationID uuid.UUID) (*domain.Stored, error)
	// Queue starts an analysis or starts it again after a failure with attempts left; it leaves any other row alone.
	Queue(ctx context.Context, applicationID, interviewID, requestedBy uuid.UUID) error
	ListOpen(ctx context.Context, limit int32) ([]domain.Stored, error)
	MarkRunning(ctx context.Context, applicationID uuid.UUID, operationURL string) (bool, error)
	MarkSucceeded(ctx context.Context, applicationID uuid.UUID, summary string, events []domain.AnalysisEvent, usage domain.Usage) (bool, error)
	MarkFailed(ctx context.Context, applicationID uuid.UUID, reason domain.AnalysisFailureReason) (bool, error)
	// RecordAccess audits one Recruiter read of a finished analysis.
	RecordAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error
}

// Recordings gives the analyzer a link to the recording of an Application's interview. A recording that is
// missing, not ready or no longer what was verified is an error that is not transient.
type Recordings interface {
	AnalysisLink(ctx context.Context, applicationID uuid.UUID, ttl time.Duration) (string, error)
}

// Analyzer is the provider. contentunderstanding.Client implements it.
type Analyzer interface {
	Start(ctx context.Context, sourceURL string) (string, error)
	Poll(ctx context.Context, operation string) (contentunderstanding.Outcome, error)
}

// Settings bound the work of one analysis.
type Settings struct {
	// Timeout is how long a started analysis may run. Zero uses DefaultTimeout.
	Timeout time.Duration
	// QueueTimeout is how long a request may wait to be started. Zero uses DefaultQueueTimeout.
	QueueTimeout time.Duration
}

type Service struct {
	repository Repository
	recordings Recordings
	analyzer   Analyzer
	settings   Settings
	now        func() time.Time
}

// New builds the service. A nil analyzer means the feature is off: Get reports it unavailable and Request
// refuses.
func New(repository Repository, recordings Recordings, analyzer Analyzer, settings Settings) (*Service, error) {
	if repository == nil || recordings == nil {
		return nil, fmt.Errorf("video analysis repository and recordings are required")
	}
	if settings.Timeout <= 0 {
		settings.Timeout = DefaultTimeout
	}
	if settings.QueueTimeout <= 0 {
		settings.QueueTimeout = DefaultQueueTimeout
	}
	return &Service{repository: repository, recordings: recordings, analyzer: analyzer, settings: settings, now: time.Now}, nil
}

// Get returns whether the analysis is available and the analysis already asked for. A finished analysis is
// audited like a recording read: if the audit row cannot be written, nothing is returned.
func (s *Service) Get(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.AnalysisState, error) {
	if role != recruiterRole {
		return domain.AnalysisState{}, apperror.New(apperror.CodeForbidden, "only recruiters can read a video analysis")
	}
	if _, err := s.repository.Target(ctx, recruiterID, postingID, applicationID); err != nil {
		return domain.AnalysisState{}, err
	}
	state := domain.AnalysisState{Available: s.analyzer != nil}
	stored, err := s.repository.Get(ctx, applicationID)
	if err != nil {
		return domain.AnalysisState{}, err
	}
	if stored == nil {
		return state, nil
	}
	if stored.Status == domain.StatusSucceeded {
		if err := s.repository.RecordAccess(ctx, recruiterID, applicationID, stored.InterviewID); err != nil {
			return domain.AnalysisState{}, err
		}
	}
	view := stored.View()
	state.Analysis = &view
	return state, nil
}

// Request asks for the analysis of an interviewed Application's recording. It is idempotent: an analysis that is
// queued, running or finished is returned as it is, and only a failed one with attempts left is started again.
func (s *Service) Request(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.Analysis, error) {
	if role != recruiterRole {
		return domain.Analysis{}, apperror.New(apperror.CodeForbidden, "only recruiters can ask for a video analysis")
	}
	// Ownership first: someone else's Application is not found whether or not the feature is on.
	target, err := s.repository.Target(ctx, recruiterID, postingID, applicationID)
	if err != nil {
		return domain.Analysis{}, err
	}
	if s.analyzer == nil {
		return domain.Analysis{}, domain.ErrUnavailable
	}
	if target.InterviewID == nil || !target.Completed || !target.RecordingReady {
		return domain.Analysis{}, domain.ErrNoRecording
	}
	existing, err := s.repository.Get(ctx, applicationID)
	if err != nil {
		return domain.Analysis{}, err
	}
	if existing != nil && existing.Status == domain.StatusFailed && existing.Attempts >= domain.MaxAttempts {
		return domain.Analysis{}, domain.ErrAttemptsExceeded
	}
	if err := s.repository.Queue(ctx, applicationID, *target.InterviewID, recruiterID); err != nil {
		return domain.Analysis{}, err
	}
	stored, err := s.repository.Get(ctx, applicationID)
	if err != nil {
		return domain.Analysis{}, err
	}
	if stored == nil {
		return domain.Analysis{}, apperror.New(apperror.CodeInternal, "video analysis was not stored")
	}
	logger.FromContext(ctx).Info("video analysis requested", logger.Op("videoanalysis.request"),
		logger.String("application_id", applicationID.String()), logger.String("user_id", recruiterID.String()),
		logger.String("status", string(stored.Status)), zap.Int("attempt", stored.Attempts))
	return stored.View(), nil
}

// Process is the System Handler's job: it starts every queued analysis and reads every running one, once. It
// returns how many analyses finished, succeeded or failed. A failure on one analysis is logged and does not stop
// the others; running it again is harmless.
func (s *Service) Process(ctx context.Context, now time.Time) (int, error) {
	if s.analyzer == nil {
		return 0, nil
	}
	rows, err := s.repository.ListOpen(ctx, batchSize)
	if err != nil {
		return 0, err
	}
	finished := 0
	var failures []error
	for _, row := range rows {
		if ctx.Err() != nil {
			return finished, ctx.Err()
		}
		done, err := s.advance(ctx, row, now)
		if err != nil {
			logger.FromContext(ctx).Warn("video analysis could not be advanced", logger.Op("videoanalysis.process"),
				logger.String("application_id", row.ApplicationID.String()), logger.Cause(err))
			failures = append(failures, err)
			continue
		}
		if done {
			finished++
		}
	}
	if len(failures) > 0 {
		return finished, errors.Join(failures...)
	}
	return finished, nil
}

// advance moves one analysis a step. It reports whether the analysis finished.
func (s *Service) advance(ctx context.Context, row domain.Stored, now time.Time) (bool, error) {
	if row.Status == domain.StatusQueued {
		return s.start(ctx, row, now)
	}
	return s.read(ctx, row, now)
}

// start sends the recording to the analyzer. A transient failure leaves the row queued for the next pass, until
// it has waited longer than QueueTimeout.
func (s *Service) start(ctx context.Context, row domain.Stored, now time.Time) (bool, error) {
	link, err := s.recordings.AnalysisLink(ctx, row.ApplicationID, SourceLinkTTL)
	if err != nil {
		if apperror.IsCode(err, apperror.CodeInternal) && !s.queueExpired(row, now) {
			return false, err
		}
		return s.fail(ctx, row, domain.FailedRecording, err)
	}
	// Recorded in the usage ledger (KAN-396): one row per analysis started, closed by the poll that ends it.
	usageCtx := aiusage.WithInterview(aiusage.WithTask(ctx, "video_analysis"), row.InterviewID)
	call := aiusage.Start(usageCtx, "azure_content_understanding", "video", "")
	operation, err := s.analyzer.Start(usageCtx, link)
	if err != nil {
		call.Finish(usageCtx, aiusage.Result{Err: err, HTTPStatus: providerStatus(err), Reason: "start_failed"})
		if errors.Is(err, contentunderstanding.ErrTransient) && !s.queueExpired(row, now) {
			return false, nil
		}
		return s.fail(ctx, row, domain.FailedProvider, err)
	}
	call.Defer(usageCtx, usageRef(operation))
	if _, err := s.repository.MarkRunning(ctx, row.ApplicationID, operation); err != nil {
		return false, err
	}
	logger.FromContext(ctx).Info("video analysis started", logger.Op("videoanalysis.start"),
		logger.String("application_id", row.ApplicationID.String()), logger.String("interview_id", row.InterviewID.String()))
	return false, nil
}

func (s *Service) queueExpired(row domain.Stored, now time.Time) bool {
	return now.Sub(row.RequestedAt) > s.settings.QueueTimeout
}

// read polls a running analysis and keeps the result.
func (s *Service) read(ctx context.Context, row domain.Stored, now time.Time) (bool, error) {
	if row.StartedAt != nil && now.Sub(*row.StartedAt) > s.settings.Timeout {
		return s.fail(ctx, row, domain.FailedTimeout, nil)
	}
	outcome, err := s.analyzer.Poll(ctx, row.OperationURL)
	if err != nil {
		if errors.Is(err, contentunderstanding.ErrTransient) {
			return false, nil
		}
		return s.fail(ctx, row, domain.FailedProvider, err)
	}
	switch outcome.State {
	case contentunderstanding.Running:
		return false, nil
	case contentunderstanding.Failed:
		return s.fail(ctx, row, domain.FailedProvider, fmt.Errorf("the analyzer failed (%s)", outcome.Code))
	}
	aiusage.Resume(ctx, usageRef(row.OperationURL)).Finish(ctx, aiusage.Result{Quantities: billed(outcome.Result.Usage)})
	summary, events := Normalize(outcome.Result)
	usage := domain.Usage{
		VideoSeconds:           outcome.Result.Usage.VideoHours * 3600,
		ContextualizationToken: outcome.Result.Usage.ContextualizationToken,
		InputTokens:            outcome.Result.Usage.InputTokens,
		OutputTokens:           outcome.Result.Usage.OutputTokens,
	}
	changed, err := s.repository.MarkSucceeded(ctx, row.ApplicationID, summary, events, usage)
	if err != nil {
		return false, err
	}
	if changed {
		logger.FromContext(ctx).Info("video analysis finished", logger.Op("videoanalysis.finish"),
			logger.String("application_id", row.ApplicationID.String()), zap.Int("events", len(events)),
			zap.Float64("video_seconds", usage.VideoSeconds), zap.Int64("input_tokens", usage.InputTokens),
			zap.Int64("output_tokens", usage.OutputTokens))
	}
	return changed, nil
}

// fail ends an analysis with a reason the UI can show. cause is logged and never stored.
func (s *Service) fail(ctx context.Context, row domain.Stored, reason domain.AnalysisFailureReason, cause error) (bool, error) {
	// An analysis given up on after it started may still be billed, so its cost stays unknown.
	if row.OperationURL != "" {
		aiusage.Resume(ctx, usageRef(row.OperationURL)).Finish(ctx, aiusage.Result{Err: errAbandoned, Reason: string(reason)})
	}
	changed, err := s.repository.MarkFailed(ctx, row.ApplicationID, reason)
	if err != nil {
		return false, err
	}
	if changed {
		fields := []zap.Field{logger.Op("videoanalysis.fail"), logger.String("application_id", row.ApplicationID.String()),
			logger.String("reason", string(reason))}
		if cause != nil {
			fields = append(fields, logger.Cause(cause))
		}
		logger.FromContext(ctx).Warn("video analysis failed", fields...)
	}
	return changed, nil
}

// Normalize cleans and bounds what the analyzer returned. Every text is model output: it is stripped of
// control and invisible characters and capped, an unknown label becomes OTHER, a time that is negative, not a
// number or past the video is dropped, an end before its start is dropped, an event with no description is
// dropped, and the list is ordered by start time and capped.
func Normalize(result contentunderstanding.Result) (string, []domain.AnalysisEvent) {
	summary := text(result.Summary, domain.MaxSummaryRunes)
	events := make([]domain.AnalysisEvent, 0, len(result.Events))
	for _, e := range result.Events {
		description := text(e.Description, domain.MaxDescriptionRunes)
		if utf8.RuneCountInString(description) == 0 {
			continue
		}
		start, end := millis(e.StartMs), millis(e.EndMs)
		if start != nil && end != nil && *end < *start {
			end = nil
		}
		events = append(events, domain.AnalysisEvent{
			Type: domain.ParseEventType(text(e.Type, 64)), StartMs: start, EndMs: end,
			Description: description, Evidence: text(e.Evidence, domain.MaxEvidenceRunes),
		})
	}
	// Events without a time go last, in the order the analyzer listed them.
	sort.SliceStable(events, func(i, j int) bool {
		a, b := events[i].StartMs, events[j].StartMs
		switch {
		case a == nil:
			return false
		case b == nil:
			return true
		}
		return *a < *b
	})
	if len(events) > domain.MaxEvents {
		events = events[:domain.MaxEvents]
	}
	return summary, events
}

// text cleans one piece of model output and caps it.
func text(value string, max int) string {
	return strings.TrimSpace(textsafe.Truncate(textsafe.Clean(value), max))
}

// maxMillis is the longest recording a time is believed for: the provider accepts two hours.
const maxMillis = 2 * 60 * 60 * 1000

func millis(v *float64) *int64 {
	if v == nil || *v < 0 || *v > maxMillis {
		return nil
	}
	ms := int64(*v + 0.5)
	return &ms
}
