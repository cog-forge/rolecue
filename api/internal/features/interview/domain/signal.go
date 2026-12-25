package domain

// Signal is the steering signal of one core question (spec/SPEC-KAN-391-interview-policy.md): how the
// Candidate did on it, judged on content only. It is taken when the question ends and decides what happens
// next; it never feeds the score, and nobody sees it. A question without a signal (the model failed or timed
// out, or was never asked) has none: the zero value.
type Signal string

const (
	SignalNone     Signal = ""
	SignalStrong   Signal = "strong"
	SignalAdequate Signal = "adequate"
	SignalWeak     Signal = "weak"
	SignalOffFocus Signal = "off_focus"
)

// SignalSource says where a stored signal came from: the signal model, or a confirmed skip (always weak).
type SignalSource string

const (
	SignalFromModel SignalSource = "model"
	SignalFromSkip  SignalSource = "skip"
)

// ParseSignal reads a signal from untrusted text. Anything outside the vocabulary is no signal.
func ParseSignal(text string) Signal {
	switch s := Signal(text); s {
	case SignalStrong, SignalAdequate, SignalWeak, SignalOffFocus:
		return s
	}
	return SignalNone
}

// Poor reports a signal that counts toward an early stop: weak or off focus.
func (s Signal) Poor() bool {
	return s == SignalWeak || s == SignalOffFocus
}

// SettleSignal applies the clarification rule to a model signal: an answer counts as off focus only after the
// interviewer asked about it at least once (a follow-up), because the first miss may come from not
// understanding the English question. An off-focus signal on a core question nobody followed up on is no
// signal. followUps is how many follow-ups the question got.
func SettleSignal(s Signal, followUps int) Signal {
	if s == SignalOffFocus && followUps == 0 {
		return SignalNone
	}
	return s
}

// DefaultEarlyStopRun is how many poor core questions in a row end a session early: every practice session,
// and a recruitment session whose posting sets no run of its own.
const DefaultEarlyStopRun = 3

// EarlyStopDisabled is the posting early_stop_run that turns the early stop off for its recruitment sessions.
const EarlyStopDisabled int32 = -1

// EarlyStopRunFor is the run that stops a session early, from its posting's early_stop_run (nil for practice
// and for a posting that sets none, which use DefaultEarlyStopRun). ok is false when the posting turned the
// early stop off.
func EarlyStopRunFor(configured *int32) (run int, ok bool) {
	switch {
	case configured == nil || *configured == 0:
		return DefaultEarlyStopRun, true
	case *configured == EarlyStopDisabled || *configured < 0:
		return 0, false
	}
	return int(*configured), true
}

// StopsEarly decides the early stop after a core question ended. signals holds the signal of every ended core
// question in question order (SignalNone where there is none). The session stops when the last run of them
// are all poor (a run below 1 uses DefaultEarlyStopRun): a missing signal breaks the run, so a system failure never moves a Candidate toward a
// stop. A session whose last core question just ended is complete, never stopped: questionCount is the number
// of core questions the session has.
func StopsEarly(signals []Signal, questionCount int32, run int) bool {
	if run < 1 {
		run = DefaultEarlyStopRun
	}
	if int32(len(signals)) >= questionCount || len(signals) < run {
		return false
	}
	for _, s := range signals[len(signals)-run:] {
		if !s.Poor() {
			return false
		}
	}
	return true
}

// SignalContext is what the signal model sees for one ended core question: the question, every exchange about
// it (the core answer, then each follow-up and its answer; an empty answer is a skipped follow-up), the job's
// requirements and the names of the question's rubric criteria, so "strong" means what grading means. The
// expected answer is never part of it. The answers are untrusted data.
type SignalContext struct {
	// Type is the session's type: a practice signal is charged to the Candidate's AI budget.
	Type           Type
	QuestionNumber int32
	CoreQuestion   string
	Exchanges      []Exchange
	Requirements   []Requirement
	Criteria       []string
	// FollowUps is how many follow-ups the question got (SettleSignal).
	FollowUps int
}
