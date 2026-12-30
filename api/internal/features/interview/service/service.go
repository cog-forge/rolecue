package service

import (
	"context"
	"errors"
	"fmt"
	"runtime/debug"
	"time"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	setupdomain "github.com/cog-forge/rolecue/api/internal/features/interviewsetup/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const (
	candidateRole = "candidate"
	// defaultQuestionLimit is used when the configured question limit is zero. It is the one value the
	// metric-coverage checks of the question bank use too (evaluation/domain.DefaultQuestionLimit).
	defaultQuestionLimit = int32(evaluationdomain.DefaultQuestionLimit)
	// defaultFollowUpTimeout bounds one follow-up decision when the setting is zero.
	defaultFollowUpTimeout = 5 * time.Second
	// evaluationTimeout bounds one background evaluation, which runs after the request has returned.
	evaluationTimeout = 2 * time.Minute
	// failureWriteTimeout bounds the write that marks a panicked evaluation failed. It runs on a fresh
	// context, so an evaluation that panicked after its own timeout is still marked.
	failureWriteTimeout = 10 * time.Second
)

// Repository is the persistence contract of interview sessions. It runs each write in one transaction and
// takes the locks the rules need; the service decides what may be asked and what the Candidate sees.
type Repository interface {
	Create(ctx context.Context, params domain.CreateParams) (domain.Session, bool, error)
	Existing(ctx context.Context, params domain.CreateParams) (domain.Session, bool, error)
	Get(ctx context.Context, candidateID, id uuid.UUID) (domain.Session, error)
	AppendTurn(ctx context.Context, candidateID, id uuid.UUID, position int32, answer string) (domain.Session, error)
	End(ctx context.Context, params domain.EndParams) (domain.EndResult, error)
	ListAbandoned(ctx context.Context, now, idleBefore time.Time, limit int32) ([]domain.SessionRef, error)
	ListTimedOut(ctx context.Context, now, deadlineBefore time.Time, limit int32) ([]domain.SessionRef, error)
	ListEvaluationRetries(ctx context.Context, limit int32) ([]domain.SessionRef, error)
	MarkEvaluationFailed(ctx context.Context, id uuid.UUID) error
	ReleaseEvaluationClaim(ctx context.Context, id uuid.UUID) error
	Deliver(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string) (domain.Delivery, error)
	Peek(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string) (domain.Delivery, error)
	FollowUpContext(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string, followUpLimit int32) (domain.Delivery, *domain.FollowUpContext, error)
	SaveFollowUp(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string, question domain.AskedQuestion) (domain.Delivery, error)
	AppendFollowUp(ctx context.Context, candidateID, id uuid.UUID, followUp domain.AskedQuestion, answer string, followUpLimit int32) (domain.Session, error)
	// SkipTurn and MarkSTTFailed keep a deliberate skip apart from a recording failure (KAN-410).
	SkipTurn(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion, followUpLimit int32) (domain.Session, error)
	MarkSTTFailed(ctx context.Context, candidateID, id uuid.UUID, questionNumber int32) error
	// SignalContext, SaveSignal and Signals keep the steering signal of each core question (KAN-392).
	SignalContext(ctx context.Context, candidateID, id uuid.UUID) (*domain.SignalContext, error)
	SaveSignal(ctx context.Context, candidateID, id uuid.UUID, questionNumber int32, signal domain.Signal, source domain.SignalSource) error
	Signals(ctx context.Context, id uuid.UUID) ([]domain.Signal, error)
	// ChooseNext decides the question of the position after the core question that just ended (KAN-394). It
	// reports whether it decided one; a position decided or delivered before is left alone.
	ChooseNext(ctx context.Context, candidateID, id uuid.UUID) (bool, error)
	// SaveDraft, ConfirmDraft and DeleteStaleDrafts keep the unconfirmed spoken answer (KAN-389).
	SaveDraft(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error)
	ConfirmDraft(ctx context.Context, candidateID, id uuid.UUID, reviewed domain.AnswerDraft) (domain.Session, error)
	DeleteStaleDrafts(ctx context.Context, before time.Time) (int64, error)
}

// Evaluator scores a completed session. It writes the session's evaluation status itself; the service
// only starts it, once per session, after the first completion.
type Evaluator interface {
	Evaluate(ctx context.Context, interviewID uuid.UUID) error
}

// GradePreparer grades the core questions of a running session that ended, in the background, so the evaluation at
// the end of the session only grades what is missing (KAN-393). It must return at once and never fails the
// interview; the evaluation service provides it.
type GradePreparer interface {
	PrepareGrades(ctx context.Context, interviewID uuid.UUID)
}

// EndNotifier hears about every session that ended, whoever ended it, so a live socket of that session
// can report the end and close instead of waiting for its next command. The live engine's hub provides
// it. It must not block.
type EndNotifier interface {
	SessionEnded(interviewID uuid.UUID)
}

// ApplicationNotifier is told once when a recruitment session ended now, so the Recruiter can hear that the
// Candidate finished the interview. The Application service provides it (internal/provider wires it). It must
// not block and never fails the caller.
type ApplicationNotifier interface {
	NotifyInterviewed(ctx context.Context, applicationID uuid.UUID)
}

// Settings are the configured interview rules.
// QuestionLimit is the most core questions one session asks; zero uses the default. DefaultProviderVoiceID
// is the provider voice a live session speaks with when it has no voice of its own; empty means such a
// session is shown as text only. FollowUpLimit is the most follow-ups the live interviewer asks after one
// core question; zero turns follow-ups off. FollowUpTimeout bounds one follow-up decision; zero uses the
// default. AbandonTimeout is how long an unfinished session may go without activity before the System
// Handler ends it (KAN-180); zero leaves idle sessions alone. The early stop run is not a setting: practice
// uses domain.DefaultEarlyStopRun and a recruitment session its posting's run.
type Settings struct {
	QuestionLimit          int32
	DefaultProviderVoiceID string
	FollowUpLimit          int32
	FollowUpTimeout        time.Duration
	AbandonTimeout         time.Duration
}

// FocusReader reads what a focused practice start needs before it generates or charges anything.
type FocusReader interface {
	FocusState(ctx context.Context, candidateID, profileID, focus uuid.UUID) (domain.FocusState, error)
}

// TopicTopUp adds the bank questions a topic lacks for a focused session (KAN-347): have is how many it has
// and total how many the session needs. One model call; nothing that exists changes.
type TopicTopUp interface {
	TopUp(ctx context.Context, candidate, profile, topic uuid.UUID, have, total int) error
}

// StartSetup re-checks the saved interview setup (KAN-231) before a new session starts. It is the interview
// setup service: the same revalidation the setup endpoints answer with, so the start flow repeats no rule.
type StartSetup interface {
	Practice(ctx context.Context, userID uuid.UUID, role string, profileID uuid.UUID) (setupdomain.Setup, error)
	Recruitment(ctx context.Context, userID uuid.UUID, role string, applicationID uuid.UUID) (setupdomain.Setup, error)
}

// RecruitmentScopeResolver optionally resolves (postingID, recruiterID) for a recruitment application
// so starting a recruitment interview can invalidate recruiter- and posting-scoped caches.
type RecruitmentScopeResolver interface {
	ApplicationPostingRecruiter(ctx context.Context, applicationID uuid.UUID) (postingID, recruiterID uuid.UUID, err error)
}

type Service struct {
	setup               StartSetup
	focus               FocusReader
	topUp               TopicTopUp
	repository          Repository
	settings            Settings
	evaluator           Evaluator
	preparer            GradePreparer
	decider             FollowUpDecider
	signaler            Signaler
	clarifier           Clarifier
	llmBudget           llmbudget.Guard
	notifier            EndNotifier
	applicationNotifier ApplicationNotifier
	cache               cache.Store
	// live, when set, supplies the settings an Admin can change (practice price, core question and follow-up
	// limits, abandon timeout) on every operation. Without it the startup Settings stand.
	live bizsettings.Source
	// now is the clock the interview time limit is judged with; tests replace it.
	now func() time.Time
	// reverse is the reverse-question phase at the end of a session (KAN-416); nil keeps it off.
	reverse *reversePhase
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

func New(repository Repository, settings Settings) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("interview repository is required")
	}
	if settings.QuestionLimit <= 0 {
		settings.QuestionLimit = defaultQuestionLimit
	}
	if settings.FollowUpLimit < 0 {
		return nil, fmt.Errorf("interview follow-up limit must not be negative")
	}
	if settings.FollowUpTimeout <= 0 {
		settings.FollowUpTimeout = defaultFollowUpTimeout
	}
	if settings.AbandonTimeout < 0 {
		return nil, fmt.Errorf("interview abandon timeout must not be negative")
	}
	return &Service{repository: repository, settings: settings, now: time.Now}, nil
}

// SetSettingsSource makes the practice price, the core question limit, the follow-up limit and the abandon
// timeout follow the live business settings. Nil keeps the startup Settings. Set it before the service
// serves requests.
func (s *Service) SetSettingsSource(source bizsettings.Source) {
	s.live = source
}

// questionLimit is how many core questions a session that starts now asks.
func (s *Service) questionLimit(ctx context.Context) int32 {
	if s.live != nil {
		if n := s.live.Current(ctx).CoreQuestions; n > 0 {
			return n
		}
	}
	return s.settings.QuestionLimit
}

// practicePrice is what a practice session that starts now costs, in coins.
func (s *Service) practicePrice(ctx context.Context) int32 {
	if s.live != nil {
		return s.live.Current(ctx).PracticePriceCoins
	}
	return domain.PracticeInterviewCoins
}

// configuredFollowUpLimit is the most follow-ups one core question may get now, before the decider is
// considered.
func (s *Service) configuredFollowUpLimit(ctx context.Context) int32 {
	if s.live != nil {
		// An older saved row may hold 0; follow-ups can no longer be turned off (KAN-392).
		return max(s.live.Current(ctx).FollowUpsPerQuestion, 1)
	}
	return s.settings.FollowUpLimit
}

// abandonTimeout is how long an unfinished session may sit idle before the System Handler ends it.
func (s *Service) abandonTimeout(ctx context.Context) time.Duration {
	if s.live != nil {
		if d := s.live.Current(ctx).AbandonTimeout(); d > 0 {
			return d
		}
	}
	return s.settings.AbandonTimeout
}

// SetGradePreparer sets the optional early grading hook (KAN-393). Nil grades every question at the end of the
// session, as before. Set it before the service serves requests.
func (s *Service) SetGradePreparer(preparer GradePreparer) {
	s.preparer = preparer
}

// SetEvaluator sets the optional evaluation hook. Nil means no evaluation is started. Set it before the
// service serves requests.
func (s *Service) SetEvaluator(evaluator Evaluator) {
	s.evaluator = evaluator
}

// SetTopicTopUp enables focused practice starts to add the questions a topic lacks before they charge. Without
// it a focused start of a topic with too few questions is refused instead of topped up. Set it before the
// service serves requests.
func (s *Service) SetTopicTopUp(reader FocusReader, topUp TopicTopUp) {
	s.focus, s.topUp = reader, topUp
}

// SetStartSetup makes every new session start re-check the saved setup of its Role Profile or Application: a
// start whose setup is not saved and ready is refused before anything is charged, and a practice start uses the
// saved avatar and voice. A start that only returns an existing session (resume, retry) is never checked. Without
// it a start takes the avatar and voice from the request. Set it before the service serves requests.
func (s *Service) SetStartSetup(setup StartSetup) {
	s.setup = setup
}

// SetEndNotifier sets the optional hook told about every ended session. Set it before the service serves
// requests.
func (s *Service) SetEndNotifier(notifier EndNotifier) {
	s.notifier = notifier
}

// SetApplicationNotifier sets the optional hook told when a recruitment session ended now. Set it before the
// service serves requests.
func (s *Service) SetApplicationNotifier(notifier ApplicationNotifier) {
	s.applicationNotifier = notifier
}

// Create starts a session, or returns the existing recruitment session for the Application. The bool is
// true only when a session was created, so the handler can answer 201 or 200.
func (s *Service) Create(ctx context.Context, candidateID uuid.UUID, role string, input domain.CreateInput) (domain.Session, bool, error) {
	if role != candidateRole {
		return domain.Session{}, false, apperror.New(apperror.CodeForbidden, "only candidates can start interviews")
	}
	if err := validateCreate(input); err != nil {
		return domain.Session{}, false, err
	}
	params := domain.CreateParams{
		CandidateID: candidateID, Type: input.Type, RoleProfileID: input.RoleProfileID,
		ApplicationID: input.ApplicationID, AvatarID: input.AvatarID, VoiceID: input.VoiceID,
		QuestionLimit: s.questionLimit(ctx), FocusItemID: input.FocusItemID,
	}
	if input.Type == domain.TypePractice {
		params.PracticeCoins = s.practicePrice(ctx)
		if input.IdempotencyKey != "" {
			key := candidateID.String() + ":" + input.IdempotencyKey
			params.StartKey = &key
		}
	}
	// Reserve the session's AI budget before anything is charged: an accepted session is always scored, so
	// the user hears about a spent budget now, not after answering every question. A start that creates
	// nothing (a retry, a resume of the same session) gives the reservation back. A recruitment session
	// takes no reservation: the recruiter's posting already paid for it (see chargesUserBudget).
	reserved, err := s.reserveBudget(ctx, candidateID, params.Type)
	if err != nil {
		// A replay needs no new reservation. This lookup cannot create a session or charge coins.
		if llmbudget.IsExceeded(err) {
			if existing, found, lookupErr := s.repository.Existing(ctx, params); lookupErr != nil {
				return domain.Session{}, false, lookupErr
			} else if found {
				return presentStart(existing, false), false, nil
			}
		}
		return domain.Session{}, false, err
	}
	if err := s.prepareStart(ctx, role, &params); err != nil {
		s.releaseBudget(ctx, candidateID, reserved)
		return domain.Session{}, false, err
	}
	session, created, err := s.repository.Create(ctx, params)
	if err != nil || !created {
		s.releaseBudget(ctx, candidateID, reserved)
		if err != nil {
			return domain.Session{}, false, err
		}
	}
	if created {
		if s.cache != nil && session.Type == domain.TypeRecruitment {
			ns := []string{cache.NSAdminOverview()}
			if session.ApplicationID != nil {
				if resolver, ok := s.repository.(RecruitmentScopeResolver); ok {
					lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
					postingID, recruiterID, err := resolver.ApplicationPostingRecruiter(lookupCtx, *session.ApplicationID)
					cancel()
					if err == nil {
						if postingID != uuid.Nil {
							ns = append(ns, cache.NSApplicationsPosting(postingID))
						}
						if recruiterID != uuid.Nil {
							ns = append(ns, cache.NSRecruiterOverview(recruiterID))
						}
					}
				}
			}
			s.cache.Bump(ns...)
		}
		logger.FromContext(ctx).Info("interview started",
			logger.Op("interview.start"),
			logger.String("interview_id", session.ID.String()),
			logger.String("user_id", candidateID.String()),
			logger.String("type", string(session.Type)),
			logger.Int("question_count", int(session.QuestionCount)),
		)
	}
	return presentStart(session, created), created, nil
}

// presentStart is presentSession for the answer to a start: it also says whether the session is new or was
// already there, so the client never has to guess from the status code.
func presentStart(session domain.Session, created bool) domain.Session {
	session = presentSession(session)
	resumed := !created
	session.Resumed = &resumed
	return session
}

// prepareStart runs what a new session needs checked before anything is charged. It reads the focus topic
// (when focused), then lets a start that only returns an existing session through unchecked (a resume, a retry
// with the same key, the open practice session of the profile, the Application's recruitment session: none of
// them may be blocked by a setup that changed since), then re-checks the saved setup and finally tops up a
// focused topic. A failure here leaves no session and no debit. The start checks every condition again under
// the practice start lock.
func (s *Service) prepareStart(ctx context.Context, role string, params *domain.CreateParams) error {
	var state domain.FocusState
	focused := params.FocusItemID != nil && s.focus != nil
	if focused {
		// The topic is checked first, so a topic that is not the profile's is refused even while a session is open.
		var err error
		state, err = s.focus.FocusState(ctx, params.CandidateID, *params.RoleProfileID, *params.FocusItemID)
		if err != nil {
			return err
		}
	}
	if !focused && s.setup == nil {
		return nil
	}
	if _, found, existingErr := s.repository.Existing(ctx, *params); existingErr != nil || found {
		return existingErr
	}
	if err := s.checkSetup(ctx, role, params); err != nil {
		return err
	}
	if !focused {
		return nil
	}
	return s.topUpFocus(ctx, *params, state)
}

// topUpFocus prepares a focused practice start: it checks the Roadmap and, when the topic has fewer bank
// questions than a session asks, generates the missing ones in one bounded call.
func (s *Service) topUpFocus(ctx context.Context, params domain.CreateParams, state domain.FocusState) error {
	if !state.RoadmapReady {
		return domain.ErrRoadmapNotReady
	}
	need := int(params.QuestionLimit)
	if state.Questions >= need || s.topUp == nil {
		return nil
	}
	if s.llmBudget != nil {
		if err := s.llmBudget.Consume(ctx, params.CandidateID); err != nil {
			return err
		}
	}
	err := s.topUp.TopUp(ctx, params.CandidateID, *params.RoleProfileID, *params.FocusItemID, state.Questions, need)
	if err != nil {
		s.releaseBudget(ctx, params.CandidateID, s.llmBudget != nil)
		if apperror.IsCode(err, apperror.CodeRequirementsNotConfirmed) {
			return domain.ErrRoleProfileRequired
		}
		return err
	}
	return nil
}

// checkSetup re-checks the saved setup of a start that would create a new session. A setup that is not saved,
// or saved and not ready, refuses the start; the blockers are the setup's own. A practice start uses the saved
// avatar and voice: an avatar_id or voice_id in the request is optional, and one that differs from the saved
// choice is refused instead of silently replaced. A recruitment start has nothing to apply: the posting's
// avatar and voice are locked and the repository reads them itself.
func (s *Service) checkSetup(ctx context.Context, role string, params *domain.CreateParams) error {
	if s.setup == nil {
		return nil
	}
	if params.Type == domain.TypeRecruitment {
		setup, err := s.setup.Recruitment(ctx, params.CandidateID, role, *params.ApplicationID)
		if err != nil {
			return err
		}
		return setupRefusal(setup)
	}
	setup, err := s.setup.Practice(ctx, params.CandidateID, role, *params.RoleProfileID)
	if err != nil {
		return err
	}
	if err := setupRefusal(setup); err != nil {
		return err
	}
	// Ready means both choices are present and usable.
	if params.AvatarID != nil && *params.AvatarID != setup.Avatar.ID {
		return apperror.New(apperror.CodeValidation, "avatar_id does not match the saved setup: save the setup first or omit avatar_id")
	}
	if params.VoiceID != nil && *params.VoiceID != setup.Voice.ID {
		return apperror.New(apperror.CodeValidation, "voice_id does not match the saved setup: save the setup first or omit voice_id")
	}
	params.AvatarID, params.VoiceID = &setup.Avatar.ID, &setup.Voice.ID
	return nil
}

// SetupBlocker is one entry of the blockers in the details of SETUP_NOT_READY. It has the shape of the blockers
// of GET /interview-setups: a stable code and the setup field it is about, when there is one.
type SetupBlocker struct {
	Code  string `json:"code"`
	Field string `json:"field,omitempty"`
}

// SetupNotReadyDetails is the error.details of SETUP_NOT_READY.
type SetupNotReadyDetails struct {
	Blockers []SetupBlocker `json:"blockers"`
}

// setupRefusal is nil for a ready setup. Otherwise it is the refusal of the start: a blocker the start flow
// always reported with its own code keeps that code (an unconfirmed Role Profile, a bank that is not ready, an
// Application that is not eligible or past its deadline), and everything else, which is what the Candidate can
// fix in the setup (avatar, voice, environment), is SETUP_NOT_READY with every blocker in its details.
func setupRefusal(setup setupdomain.Setup) error {
	if setup.Ready {
		return nil
	}
	for _, code := range []struct {
		blocker setupdomain.BlockerCode
		err     error
	}{
		{setupdomain.BlockerRoleProfileNotConfirmed, domain.ErrRoleProfileRequired},
		{setupdomain.BlockerQuestionBankNotReady, domain.ErrQuestionBankNotReady},
		{setupdomain.BlockerApplicationNotEligible, domain.ErrApplicationNotEligible},
		{setupdomain.BlockerDeadlinePassed, domain.ErrApplicationNotEligible},
	} {
		for _, blocker := range setup.Blockers {
			if blocker.Code == code.blocker {
				return code.err
			}
		}
	}
	details := SetupNotReadyDetails{Blockers: make([]SetupBlocker, 0, len(setup.Blockers))}
	for _, blocker := range setup.Blockers {
		details.Blockers = append(details.Blockers, SetupBlocker{Code: string(blocker.Code), Field: blocker.Field})
	}
	return apperror.New(apperror.CodeSetupNotReady, "The interview setup is not ready to start.").WithDetails(details)
}

// chargesUserBudget says whether an interview of this type counts against the candidate's daily AI budget.
// A recruitment session does not: the recruiter's posting paid for it, and a candidate who spent the day's
// budget on practice must not be locked out of an interview someone else already paid for, nor get a
// weaker one because its follow-ups were skipped. It is a refusal of the one type, so a session type added
// later is charged until someone decides otherwise.
func chargesUserBudget(t domain.Type) bool { return t != domain.TypeRecruitment }

// reserveBudget takes one call of the user's daily AI budget for the session about to start. It is a no-op
// without a configured budget and for a session type that is not charged. The bool says whether a call was
// taken, so it can be given back.
func (s *Service) reserveBudget(ctx context.Context, userID uuid.UUID, t domain.Type) (bool, error) {
	if s.llmBudget == nil || !chargesUserBudget(t) {
		return false, nil
	}
	if err := s.llmBudget.Consume(ctx, userID); err != nil {
		return false, err
	}
	return true, nil
}

func (s *Service) releaseBudget(ctx context.Context, userID uuid.UUID, reserved bool) {
	if !reserved {
		return
	}
	// Detached: a client that hung up must not leave the reservation taken.
	if err := s.llmBudget.Release(context.WithoutCancel(ctx), userID); err != nil {
		logger.FromContext(ctx).Warn("llm budget reservation could not be released",
			logger.Op("interview.budget_release"), logger.String("user_id", userID.String()), logger.Cause(err))
	}
}

// Get reads one of the Candidate's sessions.
func (s *Service) Get(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, error) {
	if role != candidateRole {
		return domain.Session{}, apperror.New(apperror.CodeForbidden, "only candidates can read interviews")
	}
	session, err := s.repository.Get(ctx, candidateID, id)
	if err != nil {
		return domain.Session{}, err
	}
	return presentSession(session), nil
}

// Resume returns the same session. It has no side effects and never charges; a completed session is
// refused, and so is a recruitment session whose window closed, as Deliver refuses it.
func (s *Service) Resume(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, error) {
	if role != candidateRole {
		return domain.Session{}, apperror.New(apperror.CodeForbidden, "only candidates can resume interviews")
	}
	session, err := s.repository.Get(ctx, candidateID, id)
	if err != nil {
		return domain.Session{}, err
	}
	if session.CompletedAt != nil {
		return domain.Session{}, domain.ErrInterviewCompleted
	}
	// A session out of time is not resumed: it ends now, as the live socket would end it.
	if s.timeUp(session) {
		if _, err := s.endTimedOut(ctx, candidateID, id); err != nil {
			return domain.Session{}, err
		}
		return domain.Session{}, domain.ErrInterviewCompleted
	}
	if session.WindowClosed {
		return domain.Session{}, domain.ErrApplicationNotEligible
	}
	return presentSession(session), nil
}

// AppendTurn stores the Candidate's answer to the next question. The answer is trimmed and bounded here;
// the position and the retry rule are checked by the repository under the session lock.
func (s *Service) AppendTurn(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position int32, answer string) (domain.Session, error) {
	if role != candidateRole {
		return domain.Session{}, apperror.New(apperror.CodeForbidden, "only candidates can answer interviews")
	}
	if position < 1 {
		return domain.Session{}, apperror.New(apperror.CodeValidation, "position must be at least 1")
	}
	normalized, err := normalizeAnswer(answer)
	if err != nil {
		return domain.Session{}, err
	}
	session, err := s.repository.AppendTurn(ctx, candidateID, id, position, normalized)
	if err != nil {
		return domain.Session{}, err
	}
	logger.FromContext(ctx).Info("interview answer recorded",
		logger.Op("interview.answer"),
		logger.String("interview_id", id.String()),
		logger.String("user_id", candidateID.String()),
		logger.Int("question_index", int(position)),
		logger.Int("answered_count", int(session.AnsweredCount)),
		logger.Int("question_count", int(session.QuestionCount)),
		logger.Int("bytes", len(normalized)),
	)
	session, err = s.endAfterAnswerIfTimeUp(ctx, candidateID, id, session)
	if err != nil {
		return domain.Session{}, err
	}
	return presentSession(session), nil
}

// endAfterAnswerIfTimeUp ends a session whose time ran out while this answer was given: the answer is
// stored first (time up never cuts an answer), then the session ends, so a REST client gets no next
// question either. It returns the session as it is now.
func (s *Service) endAfterAnswerIfTimeUp(ctx context.Context, candidateID, id uuid.UUID, session domain.Session) (domain.Session, error) {
	if !s.timeUp(session) {
		return session, nil
	}
	result, err := s.endTimedOut(ctx, candidateID, id)
	if err != nil {
		return domain.Session{}, err
	}
	return result.Session, nil
}

// Deliver restores the open follow-up or prepares the next core question, frozen with the session's
// provider voice. It never charges or consumes a slot. A completed session is INTERVIEW_COMPLETED and
// a closed recruitment window APPLICATION_NOT_ELIGIBLE.
func (s *Service) Deliver(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Delivery, error) {
	if role != candidateRole {
		return domain.Delivery{}, apperror.New(apperror.CodeForbidden, "only candidates can take interviews")
	}
	if err := s.endIfTimeUp(ctx, candidateID, id); err != nil {
		return domain.Delivery{}, err
	}
	return s.repository.Deliver(ctx, candidateID, id, s.settings.DefaultProviderVoiceID)
}

// Peek reads the session at its turn boundary like Deliver, without delivering anything: no question is
// frozen and no asked_at is written, so the time limit's clock does not start. The live engine peeks before
// the opening greeting, which comes before the first question.
func (s *Service) Peek(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Delivery, error) {
	if role != candidateRole {
		return domain.Delivery{}, apperror.New(apperror.CodeForbidden, "only candidates can take interviews")
	}
	if err := s.endIfTimeUp(ctx, candidateID, id); err != nil {
		return domain.Delivery{}, err
	}
	return s.repository.Peek(ctx, candidateID, id, s.settings.DefaultProviderVoiceID)
}

// EndIfTimeUp ends the session when its time limit ran out and reports whether it is ended now (by this
// call or earlier). The live engine calls it right before it sends a turn it prepared: a follow-up decision
// or the interviewer's speech can take long enough for the deadline to pass meanwhile.
func (s *Service) EndIfTimeUp(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (bool, error) {
	if role != candidateRole {
		return false, apperror.New(apperror.CodeForbidden, "only candidates can take interviews")
	}
	err := s.endIfTimeUp(ctx, candidateID, id)
	if errors.Is(err, domain.ErrInterviewCompleted) {
		return true, nil
	}
	return false, err
}

// endIfTimeUp is the interview time limit (decision 2026-12-07): a recruitment session whose posting has an
// interview duration runs out of time that long after its first question was delivered, judged by the
// server's clock. It runs at every turn boundary, before the next turn is decided (Deliver and FollowUp; the
// live engine calls them after an answer is stored and when a socket connects or reconnects), so time up
// never cuts an answer: the answer in progress is stored first, then the session ends here instead of asking
// a follow-up or another question. The session ends through the one end path with cause EndTimeLimit and is
// evaluated on what was answered; the caller gets INTERVIEW_COMPLETED, as for any ended session. A practice
// session, a posting without a duration, a session with no delivered question yet and an ended session are
// left alone (Deliver reports an ended one itself).
func (s *Service) endIfTimeUp(ctx context.Context, candidateID, id uuid.UUID) error {
	session, err := s.repository.Get(ctx, candidateID, id)
	if err != nil {
		return err
	}
	if !s.timeUp(session) {
		return nil
	}
	cause := domain.EndTimeLimit
	if s.reverseInvited(ctx, id) {
		cause = domain.EndByCandidate // the reverse-question phase: every core question was answered (KAN-416)
	}
	if _, err := s.end(ctx, domain.EndParams{CandidateID: candidateID, ID: id, Cause: cause}); err != nil {
		return err
	}
	return domain.ErrInterviewCompleted
}

// timeUp is the one time-limit rule: an unfinished recruitment session whose deadline is reached by the
// server's clock.
func (s *Service) timeUp(session domain.Session) bool {
	return session.CompletedAt == nil && session.Type == domain.TypeRecruitment && domain.TimeUp(session.Deadline, s.now())
}

func (s *Service) endTimedOut(ctx context.Context, candidateID, id uuid.UUID) (domain.EndResult, error) {
	return s.end(ctx, domain.EndParams{CandidateID: candidateID, ID: id, Cause: domain.EndTimeLimit})
}

// Complete ends the session for its Candidate: POST /interviews/{id}/complete and the live socket after
// the last answer both call it. Ending before every core question is answered is leaving: the session
// ends with reason left and is evaluated on what was answered (decision 2026-11-03: no pause, leaving
// ends the interview). It is idempotent; see end. Repeating it retries a failed evaluation of a practice
// session only: a failed recruitment evaluation is left to RetryEvaluations.
func (s *Service) Complete(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, error) {
	if role != candidateRole {
		return domain.Session{}, apperror.New(apperror.CodeForbidden, "only candidates can complete interviews")
	}
	// Leaving after the time ran out is the time limit ending it, not the Candidate.
	cause := domain.EndByCandidate
	session, err := s.repository.Get(ctx, candidateID, id)
	if err != nil {
		return domain.Session{}, err
	}
	if s.timeUp(session) && !s.reverseInvited(ctx, id) {
		cause = domain.EndTimeLimit
	}
	result, err := s.end(ctx, domain.EndParams{CandidateID: candidateID, ID: id, Cause: cause})
	if err != nil {
		return domain.Session{}, err
	}
	// A failed evaluation that used all its attempts is not run again; saying so beats a Complete that
	// looks successful and leaves the report failed forever. Idempotent completes of a finished or
	// running evaluation are unaffected.
	if result.EvaluationExhausted {
		return domain.Session{}, apperror.New(apperror.CodeEvaluationAttemptsExceeded, "the evaluation of this interview failed too many times and will not be retried")
	}
	return presentSession(result.Session), nil
}

// abandonBatch bounds the sessions one abandonment pass ends; the next pass takes the rest.
const abandonBatch = 100

// AbandonIdle is the System Handler's abandoned-session job (KAN-180): it ends, through the same end path
// as a completion, every unfinished session with no activity for AbandonTimeout before now. A session
// ended this way is evaluated on what was answered, is never charged again or refunded, and cannot be
// resumed. A session that became active meanwhile is left alone. It returns how many sessions it ended;
// a failure on one session is logged and does not stop the others. Running it again is harmless.
func (s *Service) AbandonIdle(ctx context.Context, now time.Time) (int, error) {
	// Drafts left in a session nothing else will end, whatever the abandonment setting is.
	if _, err := s.repository.DeleteStaleDrafts(ctx, now.Add(-staleDraftAge)); err != nil {
		return 0, err
	}
	timeout := s.abandonTimeout(ctx)
	if timeout <= 0 {
		return 0, nil
	}
	idleBefore := now.Add(-timeout)
	refs, err := s.repository.ListAbandoned(ctx, now, idleBefore, abandonBatch)
	if err != nil {
		return 0, err
	}
	return s.endAll(ctx, refs, "abandoned", "interview.abandon", func(ref domain.SessionRef) domain.EndParams {
		cause := domain.EndBySystem
		if s.reverseInvited(ctx, ref.ID) {
			cause = domain.EndByCandidate // in the reverse-question phase every core question was answered (KAN-416)
		}
		return domain.EndParams{CandidateID: ref.CandidateID, ID: ref.ID, Cause: cause, IdleBefore: &idleBefore}
	})
}

// EndTimedOut is the System Handler's safety net for the interview time limit: it ends, through the same end
// path, every unfinished recruitment session whose deadline passed more than domain.TimeLimitGrace before
// now. A live session ends at its next turn boundary (endIfTimeUp); this catches the one whose socket dropped
// and where no answer will ever arrive. The grace lets an answer started just before the deadline finish
// first. It returns how many sessions it ended; running it again is harmless.
func (s *Service) EndTimedOut(ctx context.Context, now time.Time) (int, error) {
	refs, err := s.repository.ListTimedOut(ctx, now, now.Add(-domain.TimeLimitGrace), abandonBatch)
	if err != nil {
		return 0, err
	}
	return s.endAll(ctx, refs, "timed-out", "interview.time_limit", func(ref domain.SessionRef) domain.EndParams {
		cause := domain.EndTimeLimit
		if s.reverseInvited(ctx, ref.ID) {
			cause = domain.EndByCandidate // in the reverse-question phase every core question was answered (KAN-416)
		}
		return domain.EndParams{CandidateID: ref.CandidateID, ID: ref.ID, Cause: cause}
	})
}

// RetryEvaluations is the System Handler's evaluation recovery job (N-6): it runs, through the same end path
// as a completion, the evaluation of every completed recruitment interview whose last run failed or died
// with its process. The repository claims each evaluation once and caps the attempts, so a poison interview
// stops being retried. It returns how many evaluations it started; running it again is harmless.
func (s *Service) RetryEvaluations(ctx context.Context, _ time.Time) (int, error) {
	refs, err := s.repository.ListEvaluationRetries(ctx, abandonBatch)
	if err != nil {
		return 0, err
	}
	started := 0
	var failures []error
	for _, ref := range refs {
		result, err := s.end(ctx, domain.EndParams{CandidateID: ref.CandidateID, ID: ref.ID, Cause: domain.EndBySystem, RetryEvaluation: true})
		if err != nil {
			if ctx.Err() != nil {
				return started, ctx.Err()
			}
			logger.FromContext(ctx).Warn("interview evaluation could not be retried",
				logger.Op("interview.evaluation_retry"), logger.String("interview_id", ref.ID.String()), logger.Cause(err))
			failures = append(failures, err)
			continue
		}
		if result.StartEvaluation {
			started++
		}
	}
	if len(failures) > 0 {
		return started, fmt.Errorf("%d of %d interview evaluations could not be retried: %w", len(failures), len(refs), errors.Join(failures...))
	}
	return started, nil
}

// endAll ends the listed sessions for the System Handler. A failure on one session is logged and does not
// stop the others; it returns how many sessions this pass ended.
func (s *Service) endAll(ctx context.Context, refs []domain.SessionRef, what, op string, params func(domain.SessionRef) domain.EndParams) (int, error) {
	ended := 0
	var failures []error
	for _, ref := range refs {
		result, err := s.end(ctx, params(ref))
		if err != nil {
			if ctx.Err() != nil {
				return ended, ctx.Err()
			}
			logger.FromContext(ctx).Warn(what+" interview could not be ended",
				logger.Op(op),
				logger.String("interview_id", ref.ID.String()),
				logger.Cause(err),
			)
			failures = append(failures, err)
			continue
		}
		if result.Ended {
			ended++
		}
	}
	if len(failures) > 0 {
		return ended, fmt.Errorf("%d of %d %s interviews could not be ended: %w", len(failures), len(refs), what, errors.Join(failures...))
	}
	return ended, nil
}

// end runs the one end path. The ending is logged and the live socket told once, by the call that
// ended the session; the evaluation starts once, by the call that claimed it.
func (s *Service) end(ctx context.Context, params domain.EndParams) (domain.EndResult, error) {
	result, err := s.repository.End(ctx, params)
	if err != nil {
		return domain.EndResult{}, err
	}
	session := result.Session
	if result.Ended {
		var duration time.Duration
		if session.CompletedAt != nil {
			duration = session.CompletedAt.Sub(session.StartedAt)
		}
		reason := ""
		if session.EndReason != nil {
			reason = string(*session.EndReason)
		}
		logger.FromContext(ctx).Info("interview ended",
			logger.Op("interview.end"),
			logger.String("interview_id", session.ID.String()),
			logger.String("user_id", params.CandidateID.String()),
			logger.String("type", string(session.Type)),
			logger.String("end_reason", reason),
			logger.Int("answered_count", int(session.AnsweredCount)),
			logger.Int("question_count", int(session.QuestionCount)),
			logger.Duration("duration", duration),
		)
		if s.notifier != nil {
			s.notifier.SessionEnded(session.ID)
		}
		if s.applicationNotifier != nil && session.Type == domain.TypeRecruitment && session.ApplicationID != nil {
			s.applicationNotifier.NotifyInterviewed(ctx, *session.ApplicationID)
		}
	}
	// The repository claims the evaluation for one caller: the first ending, a failed evaluation
	// retried by a repeat, or a pending one whose run died. A live or finished one is never run twice.
	if result.StartEvaluation {
		// The first run was paid for when the session started. A retry (a failed run, or one whose process
		// died) is new LLM spend, so it takes a call of the owner's budget; when none is left the claim is
		// given back and the evaluation stays failed; the owner can complete again later without losing an attempt.
		// A recruitment session is not charged, its attempts are capped by the evaluation attempt limit instead.
		if result.EvaluationAttempt > 1 && s.llmBudget != nil && chargesUserBudget(session.Type) {
			if err := s.llmBudget.Consume(ctx, params.CandidateID); err != nil {
				if relErr := s.repository.ReleaseEvaluationClaim(context.WithoutCancel(ctx), session.ID); relErr != nil {
					logger.FromContext(ctx).Warn("interview evaluation claim could not be released",
						logger.Op("interview.evaluate"), logger.String("interview_id", session.ID.String()), logger.Cause(relErr))
				}
				return domain.EndResult{}, err
			}
		}
		s.startEvaluation(ctx, session.ID)
	}
	return result, nil
}

// startEvaluation runs the evaluator in the background. The request context is detached, so the
// evaluation is not cancelled when the response is sent, and bounded by its own timeout.
func (s *Service) startEvaluation(ctx context.Context, interviewID uuid.UUID) {
	evaluator := s.evaluator
	if evaluator == nil {
		logger.FromContext(ctx).Warn("interview evaluation not started",
			logger.Op("interview.evaluate"),
			logger.String("interview_id", interviewID.String()),
			logger.String("reason", "no evaluator configured"),
		)
		return
	}
	go func() {
		// A panic anywhere in the evaluation must not take the API down. It is marked failed, so the next
		// Complete claims and retries it instead of waiting for the claim to go stale.
		defer s.recoverEvaluation(ctx, interviewID)
		evalCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), evaluationTimeout)
		defer cancel()
		if err := evaluator.Evaluate(evalCtx, interviewID); err != nil {
			logger.FromContext(evalCtx).Error("interview evaluation failed",
				logger.Op("interview.evaluate"),
				logger.String("interview_id", interviewID.String()),
				logger.Cause(err),
			)
		}
	}()
}

// recoverEvaluation is deferred by the evaluation goroutine. It logs a panic with its stack and marks the
// evaluation failed; a failed write is logged too, and the claim then goes stale as before.
func (s *Service) recoverEvaluation(ctx context.Context, interviewID uuid.UUID) {
	recovered := recover()
	if recovered == nil {
		return
	}
	// The panic value is not logged: a scorer panic can carry the answer text it was given.
	log := logger.FromContext(ctx)
	log.Error("interview evaluation panicked",
		logger.Op("interview.evaluate"),
		logger.String("interview_id", interviewID.String()),
		logger.String("panic_type", fmt.Sprintf("%T", recovered)),
		logger.String("stack", string(debug.Stack())),
	)
	markCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), failureWriteTimeout)
	defer cancel()
	if err := s.repository.MarkEvaluationFailed(markCtx, interviewID); err != nil {
		log.Error("mark panicked interview evaluation failed",
			logger.Op("interview.evaluate"),
			logger.String("interview_id", interviewID.String()),
			logger.Cause(err),
		)
	}
}

// presentSession is the Candidate's view of a session. Recruitment sessions never show turns; the
// current question is the only question they see, and a failed evaluation is not shown to them.
func presentSession(session domain.Session) domain.Session {
	session.EvaluationStatus = session.EvaluationStatus.ForCandidate(session.Type)
	if session.Type != domain.TypePractice {
		session.Turns = nil
	}
	return session
}

// validateCreate checks the fields each session type needs before the repository reads anything.
func validateCreate(input domain.CreateInput) error {
	switch input.Type {
	case domain.TypePractice:
		if input.RoleProfileID == nil {
			return apperror.New(apperror.CodeValidation, "role_profile_id is required for a practice interview")
		}
		if input.ApplicationID != nil {
			return apperror.New(apperror.CodeValidation, "application_id is only for a recruitment interview")
		}
	case domain.TypeRecruitment:
		if input.ApplicationID == nil {
			return apperror.New(apperror.CodeValidation, "application_id is required for a recruitment interview")
		}
		// The posting fixes the interviewer and the voice; the Candidate cannot choose their own.
		if input.AvatarID != nil || input.VoiceID != nil {
			return apperror.New(apperror.CodeValidation, "avatar_id and voice_id are fixed by the job posting for a recruitment interview")
		}
		if input.FocusItemID != nil {
			return apperror.New(apperror.CodeValidation, "focus_item_id is only for a practice interview")
		}
	default:
		return apperror.New(apperror.CodeValidation, "type must be practice or recruitment")
	}
	return nil
}
