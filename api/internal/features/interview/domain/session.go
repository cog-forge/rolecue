package domain

import (
	"math"
	"time"

	"github.com/google/uuid"
)

// Type is the kind of interview session. A practice session is the Candidate's own rehearsal and is paid
// for; a recruitment session is the Recruiter's interview of an Application and is free for the Candidate.
type Type string

const (
	TypePractice    Type = "practice"
	TypeRecruitment Type = "recruitment"
)

// EvaluationStatus is the state of the evaluation of a completed session. The evaluator writes it.
type EvaluationStatus string

const (
	EvaluationPending   EvaluationStatus = "pending"
	EvaluationCompleted EvaluationStatus = "completed"
	EvaluationFailed    EvaluationStatus = "failed"
)

// ForCandidate is the evaluation state the Candidate may see. A failed evaluation of a recruitment interview
// is the Recruiter's and the System Handler's concern, so the Candidate sees the interview as completed.
func (s EvaluationStatus) ForCandidate(t Type) EvaluationStatus {
	if t == TypeRecruitment && s == EvaluationFailed {
		return EvaluationCompleted
	}
	return s
}

// RecordStatus is the state of a recruitment recording. Only the recording feature writes it.
type RecordStatus string

const (
	RecordNone       RecordStatus = "none"
	RecordUploading  RecordStatus = "uploading"
	RecordProcessing RecordStatus = "processing"
	RecordReady      RecordStatus = "ready"
	RecordFailed     RecordStatus = "failed"
	// RecordDeleted is a recording purged after the retention period: the object and its key are gone.
	RecordDeleted RecordStatus = "deleted"
)

// EndReason is how a session ended. Every ending goes through the one end path (the repository's End):
// EndCompleted when every core question was answered, EndLeft when the Candidate ended it early,
// EndAbandoned when the System Handler ended it after the inactivity timeout, and EndTimedOut when a
// recruitment session used up its posting's interview time limit, and EndStoppedEarly when a configured run of core
// questions in a row were weak or off focus (KAN-392). A session ended before the reason was recorded has
// none.
type EndReason string

const (
	EndCompleted    EndReason = "completed"
	EndLeft         EndReason = "left"
	EndAbandoned    EndReason = "abandoned"
	EndTimedOut     EndReason = "timed_out"
	EndStoppedEarly EndReason = "stopped_early"
)

// EndCause is who ends a session: the Candidate (a normal completion or leaving early, told apart by
// the answers stored), the System Handler after the inactivity timeout, or the interview time limit of a
// recruitment session (TimeUp), or the early stop after poor answers (StopsEarly).
type EndCause int

const (
	EndByCandidate EndCause = iota
	EndBySystem
	EndTimeLimit
	EndEarlyStop
)

// ReasonFor decides the end reason under the session lock. A Candidate ending the session after every
// core question is answered completed it, earlier they left it; the System Handler only abandons. The time
// limit always times it out, even when the last core answer was the one finishing past the deadline: the
// session did not end within its time. The early stop applies only while core questions remain: once every one
// is answered the session completed.
func ReasonFor(cause EndCause, answeredCore, questionCount int32) EndReason {
	switch cause {
	case EndBySystem:
		return EndAbandoned
	case EndTimeLimit:
		return EndTimedOut
	}
	if answeredCore >= questionCount {
		return EndCompleted
	}
	if cause == EndEarlyStop {
		return EndStoppedEarly
	}
	return EndLeft
}

// TimeLimitGrace is how long after its deadline a recruitment session may stay open before the System
// Handler ends it: an answer started just before the deadline is allowed to finish (an answer lasts at most
// 3 minutes, then it is transcribed and stored), so only a session nobody answers in anymore (the socket
// dropped) is ended by the job.
const TimeLimitGrace = 5 * time.Minute

// Deadline is when a session with a time limit runs out of time: limitMinutes after its first question was
// delivered. It is nil when the session has no limit (practice, or a posting without an interview duration)
// or no question was delivered yet: the clock starts with the first question, not with the start.
func Deadline(limitMinutes *int32, firstAskedAt *time.Time) *time.Time {
	if limitMinutes == nil || *limitMinutes <= 0 || firstAskedAt == nil {
		return nil
	}
	deadline := firstAskedAt.Add(time.Duration(*limitMinutes) * time.Minute).UTC()
	return &deadline
}

// RecruitmentSubmitMargin keeps a recruitment session's deadline inside its Application's interview window,
// so the answer in progress can still be stored and the session ended before the window closes.
const RecruitmentSubmitMargin = 2 * time.Minute

// SessionDeadline is Deadline kept inside the Application's interview window: an interview must be completed
// before interview_deadline, so a session that could not use its whole time limit ends early by time limit and
// is evaluated, instead of being lost when the window closes. A posting without a duration runs to the window
// too. windowEndsAt is nil for practice. A session whose first question came inside the margin runs to the
// window's end.
func SessionDeadline(limitMinutes *int32, firstAskedAt, windowEndsAt *time.Time) *time.Time {
	deadline := Deadline(limitMinutes, firstAskedAt)
	if windowEndsAt == nil || firstAskedAt == nil {
		return deadline
	}
	end := windowEndsAt.Add(-RecruitmentSubmitMargin)
	if !end.After(*firstAskedAt) {
		end = *windowEndsAt
	}
	end = end.UTC()
	if deadline == nil || end.Before(*deadline) {
		return &end
	}
	return deadline
}

// TimeUp reports whether a session's deadline is reached at now. A session without a deadline never runs
// out of time.
func TimeUp(deadline *time.Time, now time.Time) bool {
	return deadline != nil && !now.Before(*deadline)
}

// PracticeInterviewCoins is the price of one practice session, in coins, until an Admin changes it: the default
// of the practice price business setting (internal/pkg/bizsettings) and the price of a service nobody wired a live
// settings source into. The team's original price is 5.
const PracticeInterviewCoins int32 = 5

// CreateInput is what the Candidate asks for when starting a session. It is checked by the service
// before the repository sees it.
type CreateInput struct {
	Type          Type
	RoleProfileID *uuid.UUID
	ApplicationID *uuid.UUID
	AvatarID      *uuid.UUID
	VoiceID       *uuid.UUID
	// FocusItemID is the Roadmap topic to practise (KAN-348). Nil is general practice. Only a practice start
	// has a focus; a recruitment start with one is refused.
	FocusItemID *uuid.UUID
	// IdempotencyKey is the client's optional Idempotency-Key. A practice start repeated with the same
	// key returns the first session and charges once. Recruitment starts are already idempotent.
	IdempotencyKey string
}

// CreateParams is CreateInput with the settings the repository needs to start a session: the question
// limit and the practice price. PracticeCoins is zero for recruitment sessions.
type CreateParams struct {
	CandidateID   uuid.UUID
	Type          Type
	RoleProfileID *uuid.UUID
	ApplicationID *uuid.UUID
	AvatarID      *uuid.UUID
	VoiceID       *uuid.UUID
	QuestionLimit int32
	PracticeCoins int32
	// FocusItemID is the validated intent of a practice start: the Roadmap topic, nil for general practice.
	FocusItemID *uuid.UUID
	// StartKey is the Candidate-scoped idempotency key of a practice start, nil when none was sent.
	StartKey *string
}

// CurrentQuestion is the core question available to REST clients. Position is its place in the
// conversation and QuestionNumber is its core question number. The live socket delivers open follow-ups.
type CurrentQuestion struct {
	Position       int32  `json:"position"`
	QuestionNumber int32  `json:"question_number"`
	Content        string `json:"content"`
}

// Turn is one answered question of a practice session. Position is its place in the conversation;
// QuestionNumber is the core question it belongs to, so a follow-up shares its core question's number.
type Turn struct {
	Position       int32    `json:"position"`
	QuestionNumber int32    `json:"question_number"`
	Kind           TurnKind `json:"kind" enums:"core,follow_up"`
	Question       string   `json:"question"`
	Answer         string   `json:"answer"`
	// Skipped is true when the Candidate skipped the question on purpose; Answer is then empty (KAN-410).
	Skipped bool `json:"skipped"`
}

// Session is one interview session as the Candidate sees it. Turns is set only for practice sessions:
// recruitment sessions never return turns, the question list, core question ids, the recording or any
// asset link. Turns is a pointer so a practice session with no answers still returns an empty array,
// and a recruitment session omits the key. EndReason is null while the session runs, and for a session
// ended before the reason was recorded.
type Session struct {
	ID            uuid.UUID  `json:"id"`
	Type          Type       `json:"type" enums:"practice,recruitment"`
	RoleProfileID *uuid.UUID `json:"role_profile_id"`
	ApplicationID *uuid.UUID `json:"application_id"`
	AvatarID      *uuid.UUID `json:"avatar_id"`
	VoiceID       *uuid.UUID `json:"voice_id"`
	// FocusItemID is the Roadmap topic this session practises, null for general practice and for recruitment.
	// It is what the server stored, which is what the session really asks.
	FocusItemID *uuid.UUID `json:"focus_item_id"`
	// Resumed is set only on the answer to a start: true when the session already existed (a double click, a
	// replayed Idempotency-Key, or the unfinished session of the profile), false when this start created it.
	// Compare FocusItemID with what was asked: an unfinished session keeps its own focus.
	Resumed          *bool            `json:"resumed,omitempty"`
	StartedAt        time.Time        `json:"started_at"`
	CompletedAt      *time.Time       `json:"completed_at"`
	EndReason        *EndReason       `json:"end_reason" enums:"completed,left,abandoned,timed_out,stopped_early"`
	EvaluationStatus EvaluationStatus `json:"evaluation_status" enums:"pending,completed,failed"`
	// QuestionCount is the number of core questions and AnsweredCount how many of them are answered, so
	// together they are the session's progress. Follow-ups are not counted.
	QuestionCount int32 `json:"question_count"`
	AnsweredCount int32 `json:"answered_count"`
	// AnsweredTurns is every stored answer, follow-ups included: the last answered position. The live
	// engine's position guard uses it; it is not part of the REST response.
	AnsweredTurns int32 `json:"-"`
	// WindowClosed is true for an unfinished recruitment session whose Application no longer accepts the
	// interview: it was decided or its deadline passed. Such a session shows no question.
	WindowClosed bool `json:"-"`
	// CurrentQuestion is null when every question is answered, the session is completed or the recruitment
	// window closed.
	CurrentQuestion *CurrentQuestion `json:"current_question"`
	Turns           *[]Turn          `json:"turns,omitempty"`
	// TimeLimitMinutes is the interview time limit of a recruitment session: its posting's interview
	// duration. Null for practice and for a posting without one; such a session never runs out of time.
	TimeLimitMinutes *int32 `json:"time_limit_minutes"`
	// EarlyStopRun is the posting's early stop run of a recruitment session (nil: the default, -1: off), nil
	// for practice. Never sent: a Candidate must not learn how many weak answers end the interview.
	EarlyStopRun *int32 `json:"-"`
	// Deadline is when the session runs out of time (UTC): TimeLimitMinutes after the first question was
	// delivered, and for a recruitment session never past its interview window (SessionDeadline). Null
	// before the first question and for practice. The server decides with its own clock.
	Deadline *time.Time `json:"deadline"`
}

// EndParams asks the one end path to end a session. CandidateID is the owner, also when the System Handler
// ends it. IdleBefore is set only for an abandonment: the session is ended only if its last activity is
// before it, checked again under the session lock.
type EndParams struct {
	CandidateID uuid.UUID
	ID          uuid.UUID
	Cause       EndCause
	IdleBefore  *time.Time
	// RetryEvaluation lets a repeated end of a recruitment session run its evaluation again. Only the System
	// Handler sets it: a Candidate must not see or restart a failed recruitment evaluation. A repeated end of
	// a practice session may always retry.
	RetryEvaluation bool
}

// EvaluationMaxAttempts caps how many times one interview's evaluation may be claimed (the first run and
// its retries), which bounds the LLM cost of a session the model cannot score.
const EvaluationMaxAttempts int32 = 3

// MaxEvaluationAttempts is the cap for one session type. A practice evaluation only fails through the System's
// fault (the AI or our own code), and the Candidate already paid for it, so those failures are never counted out:
// each retry is the Candidate's own click and spends their AI budget. A recruitment evaluation is retried by a
// job, so it keeps the cap.
func MaxEvaluationAttempts(sessionType Type) int32 {
	if sessionType == TypePractice {
		return math.MaxInt32
	}
	return EvaluationMaxAttempts
}

// EndResult is the session after an end. Ended is true only for the call that ended it now;
// StartEvaluation only for the call that claimed its evaluation.
type EndResult struct {
	Session         Session
	Ended           bool
	StartEvaluation bool
	// EvaluationAttempt is the attempt number the claim used (1 for the first run); 0 when nothing was
	// claimed. The first run is paid by the budget reserved when the session started, a retry is not.
	EvaluationAttempt int32
	// EvaluationExhausted is true when the evaluation needs another run but used all
	// EvaluationMaxAttempts. Only a Candidate completing the session reports it; the live socket and the
	// System Handler just do not start another evaluation.
	EvaluationExhausted bool
}

// SessionRef names a session and its owner, for the System Handler.
type SessionRef struct {
	ID          uuid.UUID
	CandidateID uuid.UUID
}

// AnsweredCore counts the answered core questions among the stored turns; follow-ups are not counted.
func AnsweredCore(turns []Turn) int32 {
	answered := int32(0)
	for _, turn := range turns {
		if turn.Kind != TurnFollowUp {
			answered++
		}
	}
	return answered
}

// TurnCoreQuestion ties one stored turn to the core question of its session it belongs to (KAN-333). It is the
// seam grading uses to group a Candidate's answers per core question: a core turn and every follow-up
// that probed it carry the same QuestionNumber and CoreQuestionID.
//
// QuestionNumber is the position of the core question among the session's assigned questions
// (interview_questions.position, 1..QuestionCount), not the position of the turn in the conversation: a
// follow-up shifts the conversation position, never the question number. CoreQuestionID is the bank
// question assigned at that position. It is internal: no Candidate response carries it.
type TurnCoreQuestion struct {
	Position       int32
	QuestionNumber int32
	Kind           TurnKind
	CoreQuestionID uuid.UUID
}

// FocusState is what a focused practice start reads before it generates or charges anything: whether the
// Roadmap of the profile is ready and how many bank questions the topic has.
type FocusState struct {
	RoadmapReady bool
	Questions    int
}
