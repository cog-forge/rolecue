package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/contentunderstanding"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

var (
	recruiter   = uuid.MustParse("00000000-0000-0000-0000-0000000000a1")
	posting     = uuid.MustParse("00000000-0000-0000-0000-0000000000b1")
	application = uuid.MustParse("00000000-0000-0000-0000-0000000000c1")
	interview   = uuid.MustParse("00000000-0000-0000-0000-0000000000d1")
	t0          = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
)

type fakeRepo struct {
	target     Target
	targetErr  error
	row        *domain.Stored
	audits     int
	auditErr   error
	queueCalls int
}

func (r *fakeRepo) Target(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (Target, error) {
	return r.target, r.targetErr
}
func (r *fakeRepo) Get(context.Context, uuid.UUID) (*domain.Stored, error) {
	if r.row == nil {
		return nil, nil
	}
	copied := *r.row
	return &copied, nil
}
func (r *fakeRepo) Queue(_ context.Context, applicationID, interviewID, requestedBy uuid.UUID) error {
	r.queueCalls++
	switch {
	case r.row == nil:
		r.row = &domain.Stored{ApplicationID: applicationID, InterviewID: interviewID, RequestedBy: requestedBy,
			Status: domain.StatusQueued, Attempts: 1, RequestedAt: t0}
	case r.row.Status == domain.StatusFailed && r.row.Attempts < domain.MaxAttempts:
		r.row.Status, r.row.Attempts, r.row.FailureReason, r.row.RequestedAt = domain.StatusQueued, r.row.Attempts+1, nil, t0
	}
	return nil
}
func (r *fakeRepo) ListOpen(context.Context, int32) ([]domain.Stored, error) {
	if r.row != nil && r.row.Status.InFlight() {
		return []domain.Stored{*r.row}, nil
	}
	return nil, nil
}
func (r *fakeRepo) MarkRunning(_ context.Context, _ uuid.UUID, operation string) (bool, error) {
	if r.row.Status != domain.StatusQueued {
		return false, nil
	}
	started := t0
	r.row.Status, r.row.OperationURL, r.row.StartedAt = domain.StatusRunning, operation, &started
	return true, nil
}
func (r *fakeRepo) MarkSucceeded(_ context.Context, _ uuid.UUID, summary string, events []domain.AnalysisEvent, usage domain.Usage) (bool, error) {
	if r.row.Status != domain.StatusRunning {
		return false, nil
	}
	r.row.Status, r.row.Summary, r.row.Events, r.row.Usage = domain.StatusSucceeded, &summary, events, &usage
	return true, nil
}
func (r *fakeRepo) MarkFailed(_ context.Context, _ uuid.UUID, reason domain.AnalysisFailureReason) (bool, error) {
	if !r.row.Status.InFlight() {
		return false, nil
	}
	r.row.Status, r.row.FailureReason, r.row.OperationURL = domain.StatusFailed, &reason, ""
	return true, nil
}
func (r *fakeRepo) RecordAccess(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) error {
	if r.auditErr != nil {
		return r.auditErr
	}
	r.audits++
	return nil
}

type fakeRecordings struct {
	link string
	err  error
	ttl  time.Duration
}

func (f *fakeRecordings) AnalysisLink(_ context.Context, _ uuid.UUID, ttl time.Duration) (string, error) {
	f.ttl = ttl
	return f.link, f.err
}

type fakeAnalyzer struct {
	operation string
	startErr  error
	outcome   contentunderstanding.Outcome
	pollErr   error
	started   []string
}

func (a *fakeAnalyzer) Start(_ context.Context, link string) (string, error) {
	a.started = append(a.started, link)
	return a.operation, a.startErr
}
func (a *fakeAnalyzer) Poll(context.Context, string) (contentunderstanding.Outcome, error) {
	return a.outcome, a.pollErr
}

func ready() Target {
	id := interview
	return Target{InterviewID: &id, Completed: true, RecordingReady: true}
}

func newService(t *testing.T, repo *fakeRepo, rec *fakeRecordings, analyzer Analyzer) *Service {
	t.Helper()
	svc, err := New(repo, rec, analyzer, Settings{})
	if err != nil {
		t.Fatal(err)
	}
	return svc
}

func code(t *testing.T, err error, want apperror.Code) {
	t.Helper()
	if !apperror.IsCode(err, want) {
		t.Fatalf("err = %v, want code %s", err, want)
	}
}

func TestNewNeedsRepositoryAndRecordings(t *testing.T) {
	if _, err := New(nil, &fakeRecordings{}, nil, Settings{}); err == nil {
		t.Error("want an error without a repository")
	}
	if _, err := New(&fakeRepo{}, nil, nil, Settings{}); err == nil {
		t.Error("want an error without recordings")
	}
}

func TestGetOnlyForRecruitersOfTheirOwnApplications(t *testing.T) {
	svc := newService(t, &fakeRepo{targetErr: domain.ErrApplicationNotFound}, &fakeRecordings{}, &fakeAnalyzer{})
	_, err := svc.Get(context.Background(), recruiter, "candidate", posting, application)
	code(t, err, apperror.CodeForbidden)
	_, err = svc.Get(context.Background(), recruiter, "recruiter", posting, application)
	code(t, err, apperror.CodeApplicationNotFound)
}

func TestGetReportsAvailabilityAndNoAnalysis(t *testing.T) {
	for _, analyzer := range []Analyzer{nil, &fakeAnalyzer{}} {
		svc := newService(t, &fakeRepo{target: ready()}, &fakeRecordings{}, analyzer)
		state, err := svc.Get(context.Background(), recruiter, "recruiter", posting, application)
		if err != nil || state.Analysis != nil || state.Available != (analyzer != nil) {
			t.Fatalf("state = %+v, err = %v", state, err)
		}
	}
}

func TestGetAuditsOnlyAFinishedAnalysis(t *testing.T) {
	for status, wantAudits := range map[domain.AnalysisStatus]int{
		domain.StatusQueued: 0, domain.StatusRunning: 0, domain.StatusFailed: 0, domain.StatusSucceeded: 1,
	} {
		summary := "s"
		repo := &fakeRepo{target: ready(), row: &domain.Stored{ApplicationID: application, InterviewID: interview, Status: status, Summary: &summary, Attempts: 1}}
		svc := newService(t, repo, &fakeRecordings{}, &fakeAnalyzer{})
		state, err := svc.Get(context.Background(), recruiter, "recruiter", posting, application)
		if err != nil || state.Analysis == nil || state.Analysis.Status != status {
			t.Fatalf("%s: state = %+v, err = %v", status, state, err)
		}
		if repo.audits != wantAudits {
			t.Errorf("%s: audits = %d, want %d", status, repo.audits, wantAudits)
		}
		if state.Analysis.Events == nil || state.Analysis.MaxAttempts != domain.MaxAttempts {
			t.Errorf("%s: view = %+v", status, state.Analysis)
		}
	}
}

func TestGetReturnsNothingWhenTheAuditCannotBeWritten(t *testing.T) {
	summary := "s"
	repo := &fakeRepo{target: ready(), auditErr: errors.New("db down"),
		row: &domain.Stored{ApplicationID: application, InterviewID: interview, Status: domain.StatusSucceeded, Summary: &summary}}
	svc := newService(t, repo, &fakeRecordings{}, &fakeAnalyzer{})
	state, err := svc.Get(context.Background(), recruiter, "recruiter", posting, application)
	if err == nil || state.Analysis != nil {
		t.Fatalf("state = %+v, err = %v", state, err)
	}
}

func TestRequestRefusals(t *testing.T) {
	id := interview
	cases := map[string]struct {
		role     string
		target   Target
		tErr     error
		analyzer Analyzer
		want     apperror.Code
	}{
		"candidate":        {role: "candidate", target: ready(), analyzer: &fakeAnalyzer{}, want: apperror.CodeForbidden},
		"not owner":        {role: "recruiter", tErr: domain.ErrApplicationNotFound, analyzer: &fakeAnalyzer{}, want: apperror.CodeApplicationNotFound},
		"feature off":      {role: "recruiter", target: ready(), analyzer: nil, want: apperror.CodeVideoAnalysisUnavailable},
		"no interview":     {role: "recruiter", target: Target{}, analyzer: &fakeAnalyzer{}, want: apperror.CodeVideoAnalysisNoRecording},
		"not completed":    {role: "recruiter", target: Target{InterviewID: &id, RecordingReady: true}, analyzer: &fakeAnalyzer{}, want: apperror.CodeVideoAnalysisNoRecording},
		"recording absent": {role: "recruiter", target: Target{InterviewID: &id, Completed: true}, analyzer: &fakeAnalyzer{}, want: apperror.CodeVideoAnalysisNoRecording},
	}
	for name, c := range cases {
		repo := &fakeRepo{target: c.target, targetErr: c.tErr}
		svc := newService(t, repo, &fakeRecordings{}, c.analyzer)
		_, err := svc.Request(context.Background(), recruiter, c.role, posting, application)
		if !apperror.IsCode(err, c.want) {
			t.Errorf("%s: err = %v, want %s", name, err, c.want)
		}
		if repo.queueCalls != 0 {
			t.Errorf("%s: queued despite the refusal", name)
		}
	}
}

func TestRequestQueuesOnceAndIsIdempotent(t *testing.T) {
	repo := &fakeRepo{target: ready()}
	svc := newService(t, repo, &fakeRecordings{}, &fakeAnalyzer{})
	first, err := svc.Request(context.Background(), recruiter, "recruiter", posting, application)
	if err != nil || first.Status != domain.StatusQueued || first.Attempts != 1 {
		t.Fatalf("first = %+v, err = %v", first, err)
	}
	second, err := svc.Request(context.Background(), recruiter, "recruiter", posting, application)
	if err != nil || second.Status != domain.StatusQueued || second.Attempts != 1 {
		t.Fatalf("second = %+v, err = %v", second, err)
	}
}

func TestRequestAfterFailureStartsAgainUntilAttemptsRunOut(t *testing.T) {
	reason := domain.FailedProvider
	repo := &fakeRepo{target: ready(), row: &domain.Stored{ApplicationID: application, InterviewID: interview,
		Status: domain.StatusFailed, Attempts: 1, FailureReason: &reason}}
	svc := newService(t, repo, &fakeRecordings{}, &fakeAnalyzer{})
	got, err := svc.Request(context.Background(), recruiter, "recruiter", posting, application)
	if err != nil || got.Status != domain.StatusQueued || got.Attempts != 2 || got.FailureReason != nil {
		t.Fatalf("retry = %+v, err = %v", got, err)
	}
	repo.row.Status, repo.row.Attempts = domain.StatusFailed, domain.MaxAttempts
	_, err = svc.Request(context.Background(), recruiter, "recruiter", posting, application)
	code(t, err, apperror.CodeVideoAnalysisAttempts)
}

func TestRequestKeepsAFinishedAnalysis(t *testing.T) {
	summary := "done"
	repo := &fakeRepo{target: ready(), row: &domain.Stored{ApplicationID: application, InterviewID: interview,
		Status: domain.StatusSucceeded, Attempts: 1, Summary: &summary}}
	svc := newService(t, repo, &fakeRecordings{}, &fakeAnalyzer{})
	got, err := svc.Request(context.Background(), recruiter, "recruiter", posting, application)
	if err != nil || got.Status != domain.StatusSucceeded || got.Summary == nil || *got.Summary != "done" {
		t.Fatalf("got = %+v, err = %v", got, err)
	}
}

func queued(at time.Time) *fakeRepo {
	return &fakeRepo{row: &domain.Stored{ApplicationID: application, InterviewID: interview, Status: domain.StatusQueued, Attempts: 1, RequestedAt: at}}
}

func TestProcessStartsAQueuedAnalysis(t *testing.T) {
	repo, rec := queued(t0), &fakeRecordings{link: "https://bucket.example/v?sig=1"}
	analyzer := &fakeAnalyzer{operation: "https://x.example/contentunderstanding/analyzerResults/op1"}
	svc := newService(t, repo, rec, analyzer)
	finished, err := svc.Process(context.Background(), t0.Add(time.Minute))
	if err != nil || finished != 0 {
		t.Fatalf("finished = %d, err = %v", finished, err)
	}
	if repo.row.Status != domain.StatusRunning || repo.row.OperationURL != analyzer.operation {
		t.Fatalf("row = %+v", repo.row)
	}
	if len(analyzer.started) != 1 || analyzer.started[0] != rec.link || rec.ttl != SourceLinkTTL {
		t.Errorf("started = %v, ttl = %v", analyzer.started, rec.ttl)
	}
}

func TestProcessWithoutAnAnalyzerDoesNothing(t *testing.T) {
	repo := queued(t0)
	svc := newService(t, repo, &fakeRecordings{}, nil)
	if n, err := svc.Process(context.Background(), t0); err != nil || n != 0 || repo.row.Status != domain.StatusQueued {
		t.Fatalf("n = %d, err = %v, row = %+v", n, err, repo.row)
	}
}

func TestProcessStartFailures(t *testing.T) {
	transient := &contentunderstanding.Error{Op: "start", Status: 503}
	_ = transient
	cases := map[string]struct {
		rec        *fakeRecordings
		startErr   error
		age        time.Duration
		wantStatus domain.AnalysisStatus
		wantReason domain.AnalysisFailureReason
		wantErr    bool
		wantDone   int
	}{
		"provider busy, waits":           {rec: &fakeRecordings{link: "https://b.example/v"}, startErr: transientError(), age: time.Minute, wantStatus: domain.StatusQueued},
		"provider busy for too long":     {rec: &fakeRecordings{link: "https://b.example/v"}, startErr: transientError(), age: time.Hour, wantStatus: domain.StatusFailed, wantReason: domain.FailedProvider, wantDone: 1},
		"provider refuses":               {rec: &fakeRecordings{link: "https://b.example/v"}, startErr: errors.New("400"), age: time.Minute, wantStatus: domain.StatusFailed, wantReason: domain.FailedProvider, wantDone: 1},
		"recording gone":                 {rec: &fakeRecordings{err: apperror.New(apperror.CodeRecordingNotFound, "gone")}, age: time.Minute, wantStatus: domain.StatusFailed, wantReason: domain.FailedRecording, wantDone: 1},
		"storage down, waits":            {rec: &fakeRecordings{err: apperror.New(apperror.CodeInternal, "storage")}, age: time.Minute, wantStatus: domain.StatusQueued, wantErr: true},
		"storage down for too long":      {rec: &fakeRecordings{err: apperror.New(apperror.CodeInternal, "storage")}, age: time.Hour, wantStatus: domain.StatusFailed, wantReason: domain.FailedRecording, wantDone: 1},
		"recording changed after verify": {rec: &fakeRecordings{err: apperror.New(apperror.CodeRecordingIntegrity, "changed")}, age: time.Minute, wantStatus: domain.StatusFailed, wantReason: domain.FailedRecording, wantDone: 1},
	}
	for name, c := range cases {
		repo := queued(t0)
		svc := newService(t, repo, c.rec, &fakeAnalyzer{startErr: c.startErr, operation: "https://x.example/contentunderstanding/analyzerResults/op"})
		done, err := svc.Process(context.Background(), t0.Add(c.age))
		if (err != nil) != c.wantErr || done != c.wantDone {
			t.Errorf("%s: done = %d, err = %v", name, done, err)
		}
		if repo.row.Status != c.wantStatus {
			t.Errorf("%s: status = %s, want %s", name, repo.row.Status, c.wantStatus)
		}
		if c.wantReason != "" && (repo.row.FailureReason == nil || *repo.row.FailureReason != c.wantReason) {
			t.Errorf("%s: reason = %v, want %s", name, repo.row.FailureReason, c.wantReason)
		}
	}
}

func transientError() error { return errors.Join(contentunderstanding.ErrTransient, errors.New("503")) }

func running(started time.Time) *fakeRepo {
	return &fakeRepo{row: &domain.Stored{ApplicationID: application, InterviewID: interview, Status: domain.StatusRunning, Attempts: 1,
		RequestedAt: started, StartedAt: &started, OperationURL: "https://x.example/contentunderstanding/analyzerResults/op"}}
}

func TestProcessKeepsTheResult(t *testing.T) {
	start, end := 14250.0, 19950.0
	repo := running(t0)
	analyzer := &fakeAnalyzer{outcome: contentunderstanding.Outcome{State: contentunderstanding.Succeeded, Result: contentunderstanding.Result{
		Summary: "A person sits.\u200b",
		Events: []contentunderstanding.Event{
			{Type: "LOOKING_AWAY", Description: "Later", Evidence: "e"},
			{Type: "PHONE_USAGE", StartMs: &start, EndMs: &end, Description: "Phone", Evidence: "seen"},
		},
		Usage: contentunderstanding.Usage{VideoHours: 0.01, ContextualizationToken: 100, InputTokens: 200, OutputTokens: 30},
	}}}
	svc := newService(t, repo, &fakeRecordings{}, analyzer)
	done, err := svc.Process(context.Background(), t0.Add(2*time.Minute))
	if err != nil || done != 1 || repo.row.Status != domain.StatusSucceeded {
		t.Fatalf("done = %d, err = %v, row = %+v", done, err, repo.row)
	}
	if *repo.row.Summary != "A person sits." {
		t.Errorf("summary = %q", *repo.row.Summary)
	}
	if len(repo.row.Events) != 2 || repo.row.Events[0].Type != domain.EventPhoneUsage || *repo.row.Events[0].StartMs != 14250 || repo.row.Events[1].StartMs != nil {
		t.Errorf("events = %+v", repo.row.Events)
	}
	if repo.row.Usage.VideoSeconds != 36 || repo.row.Usage.InputTokens != 200 {
		t.Errorf("usage = %+v", repo.row.Usage)
	}
}

func TestProcessReadFailures(t *testing.T) {
	cases := map[string]struct {
		analyzer   *fakeAnalyzer
		elapsed    time.Duration
		wantStatus domain.AnalysisStatus
		wantReason domain.AnalysisFailureReason
		wantDone   int
	}{
		"still running":        {analyzer: &fakeAnalyzer{outcome: contentunderstanding.Outcome{State: contentunderstanding.Running}}, elapsed: time.Minute, wantStatus: domain.StatusRunning},
		"poll busy":            {analyzer: &fakeAnalyzer{pollErr: transientError()}, elapsed: time.Minute, wantStatus: domain.StatusRunning},
		"poll refused":         {analyzer: &fakeAnalyzer{pollErr: errors.New("401")}, elapsed: time.Minute, wantStatus: domain.StatusFailed, wantReason: domain.FailedProvider, wantDone: 1},
		"analyzer failed":      {analyzer: &fakeAnalyzer{outcome: contentunderstanding.Outcome{State: contentunderstanding.Failed, Code: "ContentFiltered"}}, elapsed: time.Minute, wantStatus: domain.StatusFailed, wantReason: domain.FailedProvider, wantDone: 1},
		"never finishes":       {analyzer: &fakeAnalyzer{outcome: contentunderstanding.Outcome{State: contentunderstanding.Running}}, elapsed: 2 * time.Hour, wantStatus: domain.StatusFailed, wantReason: domain.FailedTimeout, wantDone: 1},
		"polled after timeout": {analyzer: &fakeAnalyzer{pollErr: transientError()}, elapsed: 2 * time.Hour, wantStatus: domain.StatusFailed, wantReason: domain.FailedTimeout, wantDone: 1},
	}
	for name, c := range cases {
		repo := running(t0)
		svc := newService(t, repo, &fakeRecordings{}, c.analyzer)
		done, err := svc.Process(context.Background(), t0.Add(c.elapsed))
		if err != nil || done != c.wantDone {
			t.Errorf("%s: done = %d, err = %v", name, done, err)
		}
		if repo.row.Status != c.wantStatus {
			t.Errorf("%s: status = %s, want %s", name, repo.row.Status, c.wantStatus)
		}
		if c.wantReason != "" && (repo.row.FailureReason == nil || *repo.row.FailureReason != c.wantReason) {
			t.Errorf("%s: reason = %v, want %s", name, repo.row.FailureReason, c.wantReason)
		}
	}
}

func TestNormalize(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	long := strings.Repeat("x", 5000)
	summary, events := Normalize(contentunderstanding.Result{
		Summary: "  Calm\x00 summary  ",
		Events: []contentunderstanding.Event{
			{Type: "BOGUS", StartMs: f(9000), EndMs: f(8000), Description: "end before start", Evidence: long},
			{Type: "PHONE_USAGE", StartMs: f(1000.6), EndMs: f(2000), Description: "first"},
			{Type: "LOOKING_AWAY", Description: "no time"},
			{Type: "DOCUMENT_USAGE", StartMs: f(-5), EndMs: f(1e12), Description: "bad times"},
			{Type: "PHONE_USAGE", StartMs: f(1), Description: " \u200b "},
		},
	})
	if summary != "Calm summary" {
		t.Errorf("summary = %q", summary)
	}
	if len(events) != 4 {
		t.Fatalf("events = %+v", events)
	}
	if events[0].Description != "first" || *events[0].StartMs != 1001 || *events[0].EndMs != 2000 {
		t.Errorf("first = %+v", events[0])
	}
	if events[1].Type != domain.EventOther || *events[1].StartMs != 9000 || events[1].EndMs != nil {
		t.Errorf("second = %+v", events[1])
	}
	if got := len([]rune(events[1].Evidence)); got != domain.MaxEvidenceRunes {
		t.Errorf("evidence runes = %d", got)
	}
	for _, e := range events[2:] {
		if e.StartMs != nil || e.EndMs != nil {
			t.Errorf("event without a valid time must come last without times: %+v", e)
		}
	}
}

func TestNormalizeCapsTheList(t *testing.T) {
	var raw []contentunderstanding.Event
	for i := 0; i < domain.MaxEvents+50; i++ {
		raw = append(raw, contentunderstanding.Event{Type: "PHONE_USAGE", Description: "d"})
	}
	if _, events := Normalize(contentunderstanding.Result{Events: raw}); len(events) != domain.MaxEvents {
		t.Fatalf("events = %d", len(events))
	}
	if _, events := Normalize(contentunderstanding.Result{}); events == nil || len(events) != 0 {
		t.Fatalf("empty result must give an empty list, got %#v", events)
	}
}
