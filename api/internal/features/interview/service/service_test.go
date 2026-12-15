package service

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// fakeRepository records what the service passes in and returns the configured answers.
func (f *fakeRepository) SkipTurn(context.Context, uuid.UUID, uuid.UUID, domain.AskedQuestion, int32) (domain.Session, error) {
	return domain.Session{}, nil
}

func (f *fakeRepository) MarkSTTFailed(context.Context, uuid.UUID, uuid.UUID, int32) error {
	return nil
}

func (f *fakeRepository) SignalContext(context.Context, uuid.UUID, uuid.UUID) (*domain.SignalContext, error) {
	return f.signalContext, nil
}

func (f *fakeRepository) SaveSignal(_ context.Context, _, _ uuid.UUID, number int32, signal domain.Signal, source domain.SignalSource) error {
	f.savedSignals = append(f.savedSignals, savedSignal{number, signal, source})
	return nil
}

func (f *fakeRepository) Signals(context.Context, uuid.UUID) ([]domain.Signal, error) {
	return f.signals, nil
}

type savedSignal struct {
	number int32
	signal domain.Signal
	source domain.SignalSource
}

type fakeRepository struct {
	// KAN-394: how often ChooseNext was asked to decide the next position, and what it answers.
	chooseCalls int
	chooseErr   error

	// KAN-392: the signal context SignalContext returns, the signals Signals returns and what SaveSignal got.
	signalContext *domain.SignalContext
	signals       []domain.Signal
	savedSignals  []savedSignal

	createParams  domain.CreateParams
	createSession domain.Session
	createCreated bool
	createErr     error
	createCalls   int

	// existing is what Existing answers: the session a replay or resume would return.
	existingSession domain.Session
	existingFound   bool
	existingErr     error

	getSession domain.Session
	getErr     error
	getCalls   int

	timedOutRefs   []domain.SessionRef
	timedOutErr    error
	timedOutNow    time.Time
	retryRefs      []domain.SessionRef
	retryErr       error
	timedOutBefore time.Time

	appendCandidate uuid.UUID
	appendPosition  int32
	appendAnswer    string
	appendSession   domain.Session
	appendErr       error
	appendCalls     int

	completeSession domain.Session
	completeFirst   bool // the repository claimed the evaluation
	completeEnded   bool // the call ended the session now
	// completeAttempts counts claims when completeCap is set: the fake then behaves like the
	// repository, claiming until completeCap attempts are used and reporting exhaustion after.
	completeAttempts  int32
	completeCap       int32
	completeExhausted bool
	// completeAttemptNo is the attempt number a scripted claim reports; 0 means the first.
	completeAttemptNo int32
	released          []uuid.UUID
	completeErr       error
	completeCalls     int
	endParams         []domain.EndParams
	// endErrs and endIdle script End per session for the abandonment pass: an error, or a session that
	// was active again under the lock (not ended).
	endErrs map[uuid.UUID]error
	endIdle map[uuid.UUID]bool

	abandonRefs       []domain.SessionRef
	abandonErr        error
	abandonNow        time.Time
	abandonIdleBefore time.Time

	deliverVoice    string
	deliverDelivery domain.Delivery
	deliverErr      error
	deliverCalls    int
	peekCalls       int

	// followUpPending is returned by FollowUpContext: the open follow-up slot, or nil.
	followUpPending *domain.FollowUpContext
	followUpLimit   int32
	followUpCalls   int
	followUpErr     error

	appendedFollowUp domain.AskedQuestion
	appendLimit      int32

	savedTake      domain.Take
	confirmSession domain.Session
	confirmed      [2]int32 // position and take of the last confirmation
	staleBefore    time.Time

	// failed receives each interview the service marks failed, so a test waits for the background
	// goroutine without sleeping.
	failed chan uuid.UUID
}

func (r *fakeRepository) Existing(context.Context, domain.CreateParams) (domain.Session, bool, error) {
	return r.existingSession, r.existingFound, r.existingErr
}

func (r *fakeRepository) Create(_ context.Context, params domain.CreateParams) (domain.Session, bool, error) {
	r.createCalls++
	r.createParams = params
	return r.createSession, r.createCreated, r.createErr
}

func (r *fakeRepository) Get(_ context.Context, _, _ uuid.UUID) (domain.Session, error) {
	r.getCalls++
	return r.getSession, r.getErr
}

func (r *fakeRepository) AppendTurn(_ context.Context, candidateID, _ uuid.UUID, position int32, answer string) (domain.Session, error) {
	r.appendCalls++
	r.appendCandidate, r.appendPosition, r.appendAnswer = candidateID, position, answer
	return r.appendSession, r.appendErr
}

func (r *fakeRepository) End(_ context.Context, params domain.EndParams) (domain.EndResult, error) {
	r.completeCalls++
	r.endParams = append(r.endParams, params)
	if err := r.endErrs[params.ID]; err != nil {
		return domain.EndResult{}, err
	}
	if r.completeErr != nil {
		return domain.EndResult{}, r.completeErr
	}
	ended := r.completeEnded && !r.endIdle[params.ID]
	if r.completeCap > 0 {
		if r.completeAttempts >= r.completeCap {
			return domain.EndResult{Session: r.completeSession, EvaluationExhausted: true}, nil
		}
		r.completeAttempts++
		return domain.EndResult{Session: r.completeSession, Ended: ended, StartEvaluation: true, EvaluationAttempt: r.completeAttempts}, nil
	}
	attempt := int32(0)
	if r.completeFirst {
		attempt = max(r.completeAttemptNo, 1)
	}
	return domain.EndResult{Session: r.completeSession, Ended: ended, StartEvaluation: r.completeFirst, EvaluationAttempt: attempt, EvaluationExhausted: r.completeExhausted}, nil
}

func (r *fakeRepository) ListAbandoned(_ context.Context, now, idleBefore time.Time, _ int32) ([]domain.SessionRef, error) {
	r.abandonNow, r.abandonIdleBefore = now, idleBefore
	return r.abandonRefs, r.abandonErr
}

func (r *fakeRepository) ListTimedOut(_ context.Context, now, deadlineBefore time.Time, _ int32) ([]domain.SessionRef, error) {
	r.timedOutNow, r.timedOutBefore = now, deadlineBefore
	return r.timedOutRefs, r.timedOutErr
}

func (r *fakeRepository) ListEvaluationRetries(_ context.Context, _ int32) ([]domain.SessionRef, error) {
	return r.retryRefs, r.retryErr
}

func (r *fakeRepository) Deliver(_ context.Context, _, _ uuid.UUID, defaultProviderVoiceID string) (domain.Delivery, error) {
	r.deliverCalls++
	r.deliverVoice = defaultProviderVoiceID
	return r.deliverDelivery, r.deliverErr
}

func (r *fakeRepository) Peek(_ context.Context, _, _ uuid.UUID, _ string) (domain.Delivery, error) {
	r.peekCalls++
	return r.deliverDelivery, r.deliverErr
}

func (r *fakeRepository) FollowUpContext(_ context.Context, _, _ uuid.UUID, _ string, followUpLimit int32) (domain.Delivery, *domain.FollowUpContext, error) {
	r.followUpCalls++
	r.followUpLimit = followUpLimit
	return r.deliverDelivery, r.followUpPending, r.followUpErr
}

func (r *fakeRepository) SaveFollowUp(_ context.Context, _, _ uuid.UUID, _ string, question domain.AskedQuestion) (domain.Delivery, error) {
	question.AskedAt = time.Now()
	d := r.deliverDelivery
	d.Question = &question
	return d, nil
}

func (r *fakeRepository) AppendFollowUp(_ context.Context, candidateID, _ uuid.UUID, followUp domain.AskedQuestion, answer string, followUpLimit int32) (domain.Session, error) {
	r.appendCalls++
	r.appendCandidate, r.appendedFollowUp, r.appendAnswer, r.appendLimit = candidateID, followUp, answer, followUpLimit
	return r.appendSession, r.appendErr
}

func (r *fakeRepository) ReleaseEvaluationClaim(_ context.Context, id uuid.UUID) error {
	r.released = append(r.released, id)
	return nil
}

func (r *fakeRepository) MarkEvaluationFailed(_ context.Context, id uuid.UUID) error {
	if r.failed != nil {
		r.failed <- id
	}
	return nil
}

func (r *fakeRepository) SaveDraft(_ context.Context, _, _ uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error) {
	r.savedTake = take
	return domain.AnswerDraft{Position: question.Position, Transcript: take.Text, Take: 1}, nil
}

func (r *fakeRepository) ConfirmDraft(_ context.Context, _, _ uuid.UUID, reviewed domain.AnswerDraft) (domain.Session, error) {
	r.confirmed = [2]int32{reviewed.Position, reviewed.Take}
	return r.confirmSession, nil
}

func (r *fakeRepository) DeleteStaleDrafts(_ context.Context, before time.Time) (int64, error) {
	r.staleBefore = before
	return 0, nil
}

// fakeEvaluator reports each call on a channel, so a test waits for the background goroutine without
// sleeping.
type fakeEvaluator struct {
	calls chan uuid.UUID
}

func newFakeEvaluator() *fakeEvaluator {
	return &fakeEvaluator{calls: make(chan uuid.UUID, 4)}
}

func (e *fakeEvaluator) Evaluate(_ context.Context, interviewID uuid.UUID) error {
	e.calls <- interviewID
	return nil
}

// panickingEvaluator panics like a scorer bug outside the scorer's own recover would.
type panickingEvaluator struct{}

func (panickingEvaluator) Evaluate(context.Context, uuid.UUID) error {
	panic("evaluation blew up")
}

var (
	candidateID   = uuid.MustParse("00000000-0000-4000-8000-000000000001")
	sessionID     = uuid.MustParse("00000000-0000-4000-8000-000000000010")
	profileID     = uuid.MustParse("00000000-0000-4000-8000-000000000020")
	applicationID = uuid.MustParse("00000000-0000-4000-8000-000000000030")
)

func newTestService(t *testing.T, repo *fakeRepository, settings Settings) *Service {
	t.Helper()
	svc, err := New(repo, settings)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return svc
}

func assertCode(t *testing.T, err error, want apperror.Code) {
	t.Helper()
	if !apperror.IsCode(err, want) {
		t.Fatalf("error = %v, want code %s", err, want)
	}
}

func practiceSession() domain.Session {
	turns := []domain.Turn{{Position: 1, Question: "Q1", Answer: "A1"}}
	return domain.Session{ID: sessionID, Type: domain.TypePractice, RoleProfileID: &profileID, Turns: &turns}
}

func recruitmentSession() domain.Session {
	turns := []domain.Turn{{Position: 1, Question: "Q1", Answer: "A1"}}
	application := applicationID
	return domain.Session{
		ID: sessionID, Type: domain.TypeRecruitment, ApplicationID: &application,
		Turns: &turns, CurrentQuestion: &domain.CurrentQuestion{Position: 2, Content: "Q2"},
	}
}

func TestNewRequiresRepository(t *testing.T) {
	if _, err := New(nil, Settings{}); err == nil {
		t.Fatal("New(nil) returned no error")
	}
}

func TestNewDefaultsQuestionLimit(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{})
	if svc.settings.QuestionLimit != defaultQuestionLimit {
		t.Fatalf("QuestionLimit = %d, want %d", svc.settings.QuestionLimit, defaultQuestionLimit)
	}
}

func TestRoleIsRequiredForEveryAction(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo, Settings{})
	ctx := context.Background()
	if _, _, err := svc.Create(ctx, candidateID, "recruiter", domain.CreateInput{Type: domain.TypePractice}); err == nil {
		t.Fatal("Create by recruiter succeeded")
	} else {
		assertCode(t, err, apperror.CodeForbidden)
	}
	if _, err := svc.Get(ctx, candidateID, "admin", sessionID); err == nil {
		t.Fatal("Get by admin succeeded")
	} else {
		assertCode(t, err, apperror.CodeForbidden)
	}
	if _, err := svc.Resume(ctx, candidateID, "recruiter", sessionID); err == nil {
		t.Fatal("Resume by recruiter succeeded")
	} else {
		assertCode(t, err, apperror.CodeForbidden)
	}
	if _, err := svc.AppendTurn(ctx, candidateID, "recruiter", sessionID, 1, "A"); err == nil {
		t.Fatal("AppendTurn by recruiter succeeded")
	} else {
		assertCode(t, err, apperror.CodeForbidden)
	}
	if _, err := svc.Complete(ctx, candidateID, "recruiter", sessionID); err == nil {
		t.Fatal("Complete by recruiter succeeded")
	} else {
		assertCode(t, err, apperror.CodeForbidden)
	}
	if repo.createCalls+repo.getCalls+repo.appendCalls+repo.completeCalls != 0 {
		t.Fatal("repository was called for a forbidden role")
	}
}

func TestCreateValidatesTypeAndReferences(t *testing.T) {
	application := applicationID
	profile := profileID
	tests := []struct {
		name  string
		input domain.CreateInput
	}{
		{name: "unknown type", input: domain.CreateInput{Type: "mock"}},
		{name: "empty type", input: domain.CreateInput{}},
		{name: "practice without role profile", input: domain.CreateInput{Type: domain.TypePractice}},
		{name: "practice with application", input: domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile, ApplicationID: &application}},
		{name: "recruitment without application", input: domain.CreateInput{Type: domain.TypeRecruitment, RoleProfileID: &profile}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &fakeRepository{}
			svc := newTestService(t, repo, Settings{})
			_, _, err := svc.Create(context.Background(), candidateID, "candidate", tt.input)
			assertCode(t, err, apperror.CodeValidation)
			if repo.createCalls != 0 {
				t.Fatal("repository was called for an invalid request")
			}
		})
	}
}

func TestCreatePracticeChargesConfiguredPrice(t *testing.T) {
	repo := &fakeRepository{createSession: practiceSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{QuestionLimit: 3})
	profile := profileID
	session, created, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{
		Type: domain.TypePractice, RoleProfileID: &profile,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if !created {
		t.Fatal("created = false, want true")
	}
	if repo.createParams.PracticeCoins != 5 || repo.createParams.QuestionLimit != 3 {
		t.Fatalf("params = %+v, want coins 5 and limit 3", repo.createParams)
	}
	if repo.createParams.CandidateID != candidateID {
		t.Fatalf("CandidateID = %s, want %s", repo.createParams.CandidateID, candidateID)
	}
	if session.Turns == nil {
		t.Fatal("practice session lost its turns")
	}
}

func TestCreateRecruitmentIsNeverCharged(t *testing.T) {
	repo := &fakeRepository{createSession: recruitmentSession(), createCreated: true}
	svc := newTestService(t, repo, Settings{})
	application := applicationID
	if _, _, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{
		Type: domain.TypeRecruitment, ApplicationID: &application,
	}); err != nil {
		t.Fatalf("Create: %v", err)
	}
	if repo.createParams.PracticeCoins != 0 {
		t.Fatalf("PracticeCoins = %d for a recruitment session, want 0", repo.createParams.PracticeCoins)
	}
}

func TestCreateExistingRecruitmentReturnsNotCreated(t *testing.T) {
	repo := &fakeRepository{createSession: recruitmentSession(), createCreated: false}
	svc := newTestService(t, repo, Settings{})
	application := applicationID
	_, created, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{
		Type: domain.TypeRecruitment, ApplicationID: &application,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if created {
		t.Fatal("created = true for an existing session, want false")
	}
}

func TestCreatePassesRepositoryErrorsThrough(t *testing.T) {
	repo := &fakeRepository{createErr: apperror.New(apperror.CodeInsufficientBalance, "insufficient coin balance")}
	svc := newTestService(t, repo, Settings{})
	profile := profileID
	_, _, err := svc.Create(context.Background(), candidateID, "candidate", domain.CreateInput{
		Type: domain.TypePractice, RoleProfileID: &profile,
	})
	assertCode(t, err, apperror.CodeInsufficientBalance)
}

func TestRecruitmentSessionNeverReturnsTurns(t *testing.T) {
	repo := &fakeRepository{getSession: recruitmentSession()}
	svc := newTestService(t, repo, Settings{})
	session, err := svc.Get(context.Background(), candidateID, "candidate", sessionID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if session.Turns != nil {
		t.Fatalf("recruitment Turns = %v, want nil", *session.Turns)
	}
	body, err := json.Marshal(session)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if strings.Contains(string(body), `"turns"`) {
		t.Fatalf("recruitment JSON has a turns key: %s", body)
	}
	if session.CurrentQuestion == nil || session.CurrentQuestion.Content != "Q2" {
		t.Fatalf("CurrentQuestion = %+v, want the current question", session.CurrentQuestion)
	}
}

func TestPracticeSessionReturnsTurnsWhenEmpty(t *testing.T) {
	empty := []domain.Turn{}
	practice := domain.Session{ID: sessionID, Type: domain.TypePractice, Turns: &empty}
	repo := &fakeRepository{getSession: practice}
	svc := newTestService(t, repo, Settings{})
	session, err := svc.Get(context.Background(), candidateID, "candidate", sessionID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	body, err := json.Marshal(session)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if !strings.Contains(string(body), `"turns":[]`) {
		t.Fatalf("practice JSON = %s, want turns []", body)
	}
}

func TestResumeReturnsSessionWithoutWriting(t *testing.T) {
	repo := &fakeRepository{getSession: practiceSession()}
	svc := newTestService(t, repo, Settings{})
	session, err := svc.Resume(context.Background(), candidateID, "candidate", sessionID)
	if err != nil {
		t.Fatalf("Resume: %v", err)
	}
	if session.ID != sessionID {
		t.Fatalf("ID = %s, want %s", session.ID, sessionID)
	}
	if repo.createCalls+repo.appendCalls+repo.completeCalls != 0 {
		t.Fatal("resume wrote through the repository")
	}
}

func TestResumeRefusesCompletedSession(t *testing.T) {
	completed := practiceSession()
	now := time.Now()
	completed.CompletedAt = &now
	repo := &fakeRepository{getSession: completed}
	svc := newTestService(t, repo, Settings{})
	_, err := svc.Resume(context.Background(), candidateID, "candidate", sessionID)
	assertCode(t, err, apperror.CodeInterviewCompleted)
}

func TestAppendTurnNormalizesAnswer(t *testing.T) {
	repo := &fakeRepository{appendSession: practiceSession()}
	svc := newTestService(t, repo, Settings{})
	if _, err := svc.AppendTurn(context.Background(), candidateID, "candidate", sessionID, 2, "  my answer \n"); err != nil {
		t.Fatalf("AppendTurn: %v", err)
	}
	if repo.appendAnswer != "my answer" {
		t.Fatalf("answer = %q, want the trimmed text", repo.appendAnswer)
	}
	if repo.appendPosition != 2 || repo.appendCandidate != candidateID {
		t.Fatalf("position = %d candidate = %s, want 2 and the caller", repo.appendPosition, repo.appendCandidate)
	}
}

func TestAppendTurnRejectsInvalidInput(t *testing.T) {
	tests := []struct {
		name     string
		position int32
		answer   string
	}{
		{name: "position zero", position: 0, answer: "A"},
		{name: "blank answer", position: 1, answer: "   \t\n"},
		{name: "answer too long", position: 1, answer: strings.Repeat("a", 8001)},
		{name: "invalid UTF-8", position: 1, answer: string([]byte{0xff, 0xfe})},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &fakeRepository{}
			svc := newTestService(t, repo, Settings{})
			_, err := svc.AppendTurn(context.Background(), candidateID, "candidate", sessionID, tt.position, tt.answer)
			assertCode(t, err, apperror.CodeValidation)
			if repo.appendCalls != 0 {
				t.Fatal("repository was called for invalid input")
			}
		})
	}
}

func TestAppendTurnAcceptsAnswerAtLimit(t *testing.T) {
	repo := &fakeRepository{appendSession: practiceSession()}
	svc := newTestService(t, repo, Settings{})
	if _, err := svc.AppendTurn(context.Background(), candidateID, "candidate", sessionID, 1, strings.Repeat("a", 8000)); err != nil {
		t.Fatalf("AppendTurn at the limit: %v", err)
	}
}

func TestAppendTurnPassesConflictThrough(t *testing.T) {
	repo := &fakeRepository{appendErr: domain.ErrTurnConflict}
	svc := newTestService(t, repo, Settings{})
	_, err := svc.AppendTurn(context.Background(), candidateID, "candidate", sessionID, 2, "A")
	assertCode(t, err, apperror.CodeInterviewTurnConflict)
}

func TestCompleteStartsEvaluationOnceAfterFirstCompletion(t *testing.T) {
	evaluator := newFakeEvaluator()
	repo := &fakeRepository{completeSession: practiceSession(), completeFirst: true, completeEnded: true}
	svc := newTestService(t, repo, Settings{})
	svc.SetEvaluator(evaluator)

	if _, err := svc.Complete(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatalf("first Complete: %v", err)
	}
	select {
	case got := <-evaluator.calls:
		if got != sessionID {
			t.Fatalf("evaluated %s, want %s", got, sessionID)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("evaluator was not started after the first completion")
	}

	repo.completeFirst, repo.completeEnded = false, false
	if _, err := svc.Complete(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatalf("repeat Complete: %v", err)
	}
	if len(evaluator.calls) != 0 {
		t.Fatalf("evaluator started %d more times on a repeat completion", len(evaluator.calls))
	}
}

func TestCompleteDoesNotStartAnEvaluationItDidNotClaim(t *testing.T) {
	evaluator := newFakeEvaluator()
	session := practiceSession()
	session.EvaluationStatus = domain.EvaluationFailed
	repo := &fakeRepository{completeSession: session, completeFirst: false}
	svc := newTestService(t, repo, Settings{})
	svc.SetEvaluator(evaluator)

	if _, err := svc.Complete(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatalf("repeat Complete: %v", err)
	}
	time.Sleep(50 * time.Millisecond)
	if len(evaluator.calls) != 0 {
		t.Fatal("the service started an evaluation the repository did not claim")
	}
}

func TestCompletePassesRepositoryErrorsThrough(t *testing.T) {
	evaluator := newFakeEvaluator()
	repo := &fakeRepository{completeErr: domain.ErrInterviewNotFound}
	svc := newTestService(t, repo, Settings{})
	svc.SetEvaluator(evaluator)
	_, err := svc.Complete(context.Background(), candidateID, "candidate", sessionID)
	assertCode(t, err, apperror.CodeInterviewNotFound)
	if len(evaluator.calls) != 0 {
		t.Fatal("evaluator started after a failed completion")
	}
}

func TestCompleteMarksAPanickingEvaluationFailed(t *testing.T) {
	repo := &fakeRepository{completeSession: practiceSession(), completeFirst: true, completeEnded: true, failed: make(chan uuid.UUID, 1)}
	svc := newTestService(t, repo, Settings{})
	svc.SetEvaluator(panickingEvaluator{})

	if _, err := svc.Complete(context.Background(), candidateID, "candidate", sessionID); err != nil {
		t.Fatalf("Complete: %v", err)
	}
	select {
	case got := <-repo.failed:
		if got != sessionID {
			t.Fatalf("marked %s failed, want %s", got, sessionID)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a panicking evaluation was not marked failed")
	}
}

func TestDeliverPassesTheDefaultVoiceAndRefusesNonCandidates(t *testing.T) {
	want := domain.Delivery{Type: domain.TypePractice, QuestionCount: 3, Question: &domain.AskedQuestion{Position: 1, Kind: domain.TurnCore, Text: "Q1"}}
	repo := &fakeRepository{deliverDelivery: want}
	svc := newTestService(t, repo, Settings{DefaultProviderVoiceID: "en-US-AvaNeural"})

	got, err := svc.Deliver(context.Background(), candidateID, "candidate", sessionID)
	if err != nil {
		t.Fatalf("Deliver: %v", err)
	}
	if got.Question == nil || got.Question.Text != "Q1" || repo.deliverVoice != "en-US-AvaNeural" {
		t.Fatalf("Deliver = %+v, default voice %q", got, repo.deliverVoice)
	}

	_, err = svc.Deliver(context.Background(), candidateID, "recruiter", sessionID)
	assertCode(t, err, apperror.CodeForbidden)
	if repo.deliverCalls != 1 {
		t.Fatalf("repository called %d times, want 1", repo.deliverCalls)
	}
}
