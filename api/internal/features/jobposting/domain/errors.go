package domain

import (
	"fmt"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

var (
	ErrNotDeletable = apperror.New(apperror.CodeJobPostingNotEditable,
		"only a pending or rejected job posting that never opened can be deleted")
	ErrNotEditable = apperror.New(apperror.CodeJobPostingNotEditable, "only a pending or rejected job posting can be edited")

	// ErrTextLocked: the JD text is corrected only after a rejection, when it may be what the Admin
	// objected to.
	ErrTextLocked = apperror.New(apperror.CodeJobPostingTextLocked, "the job description text can only be corrected after a rejection")

	// ErrPolicyNotAccepted: every submission agrees to the current version of the Job Posting Policy. See
	// CheckPolicyVersion.
	ErrPolicyNotAccepted = apperror.New(apperror.CodeJobPostingPolicyNotAccepted, "Read and accept the current Job Posting Policy before submitting.")

	ErrUnchangedSinceRejection = apperror.New(apperror.CodeJobPostingUnchanged, "Make the requested changes before sending this posting again.")
	ErrNotRejected             = apperror.New(apperror.CodeJobPostingNotRejected, "only a rejected job posting can be sent for review again")

	ErrResubmitRequired = apperror.New(apperror.CodeJobPostingNotPending, "a rejected job posting is sent for review again with resubmit")

	// ErrNotInReview: only a posting in the Admin queue can be withdrawn.
	ErrNotInReview = apperror.New(apperror.CodeJobPostingNotPending, "only a job posting waiting for Admin review can be withdrawn")

	// ErrBankNotReady: the Admin interviews from the bank, so it must not be empty when submitted.
	ErrBankNotReady = apperror.New(apperror.CodeQuestionBankNotReady, "add at least one interview question before submitting for review")

	// ErrBankLimitReached: a posting can hold at most MaxQuestionBankSize (100) core questions.
	ErrBankLimitReached = apperror.New(apperror.CodeQuestionBankLimitReached, "a job posting can have at most 100 interview questions")

	// ErrGradingIncomplete: every question needs a usable rubric and a valid expected answer before review
	// (KAN-331). The bank view says which questions and why.
	ErrGradingIncomplete = apperror.New(apperror.CodeGradingConfigIncomplete, "every question needs an active rubric and an expected answer before the posting can be submitted for review")

	// ErrMetricCoverageIncomplete: the bank cannot cover every active metric within the session question
	// limit (KAN-377). The bank view carries the coverage report that names the missing metrics; this error
	// stays generic so a log line never holds metric or bank details.
	ErrMetricCoverageIncomplete = apperror.New(apperror.CodeMetricCoverageIncomplete, "the question bank must cover every active evaluation metric before the posting can be submitted for review")

	// ErrRequirementsLocked keeps the question bank in step with what it was generated from.
	ErrRequirementsLocked = apperror.New(apperror.CodeJobPostingRequirementsLocked,
		"seniority, requirements and refinement note cannot change while the posting is pending and its question bank exists; delete its questions first")

	ErrAvatarNotOwned = apperror.Invalid("required avatar must be one of your own avatars",
		apperror.Field("required_avatar_id", apperror.ReasonNotFound))
	ErrVoiceNotActive = apperror.Invalid("required voice must be an active voice profile",
		apperror.Field("required_voice_id", apperror.ReasonUnavailable))
	ErrInterviewDuration = apperror.New(apperror.CodeJobPostingInterviewDuration,
		fmt.Sprintf("enter the interview time limit as a whole number from 1 to %d minutes", MaxInterviewDurationMinutes)).
		WithFields(apperror.OutOfRange("interview_duration", 1, MaxInterviewDurationMinutes))
	ErrEarlyStopRun = EarlyStopRunError(MaxQuestionBankSize)
	ErrSalaryRange  = apperror.New(apperror.CodeJobPostingSalaryOrder, "the maximum salary must be at least the minimum").
			WithFields(apperror.Field("salary_max", apperror.ReasonOutOfRange))
)

// CheckPolicyVersion refuses a submission that names no policy version, or one that is not current.
func CheckPolicyVersion(version string) error {
	if version != postingpolicy.Version() {
		return ErrPolicyNotAccepted
	}
	return nil
}

// EarlyStopRunError refuses an early stop that is not -1 (off) or a run from 1 to max core questions.
func EarlyStopRunError(max int) error {
	return apperror.New(apperror.CodeJobPostingEarlyStopRun,
		fmt.Sprintf("enter the early stop as a whole number of questions from 1 to %d, or -1 to turn it off", max)).
		WithFields(apperror.OutOfRange("early_stop_run", 1, max))
}

// InterviewQuestionCount is how many core questions the posting's interviews ask, as far as it is known: the
// bank once it exists (a recruitment interview asks every question), before that the Recruiter's target.
// 0 means neither is known yet.
func InterviewQuestionCount(bankQuestions int64, target *int32) int64 {
	if bankQuestions > 0 {
		if target != nil && *target > 0 && int64(*target) < bankQuestions {
			return int64(*target)
		}
		return bankQuestions
	}
	if target != nil && *target > 0 {
		return int64(*target)
	}
	return 0
}

// CheckEarlyStopRun checks an early stop against the posting's core question count (InterviewQuestionCount). A bank that does not
// exist yet (0) bounds it by the largest bank, MaxQuestionBankSize; submission checks it again.
func CheckEarlyStopRun(run *int32, coreQuestions int64) error {
	if run == nil || *run == EarlyStopDisabled {
		return nil
	}
	max := MaxQuestionBankSize
	if coreQuestions > 0 && coreQuestions < int64(max) {
		max = int(coreQuestions)
	}
	if *run < 1 || int(*run) > max {
		return EarlyStopRunError(max)
	}
	return nil
}

// MissingAmounts names the salary amounts a posting does not have. A new posting needs both, and so does a
// submission: a posting created before salaries were required may have none.
func MissingAmounts(min, max *int32) []string {
	var missing []string
	if min == nil {
		missing = append(missing, "salary_min")
	}
	if max == nil {
		missing = append(missing, "salary_max")
	}
	return missing
}

// SalaryRequired refuses the named salary fields as missing, all at once; it returns nil for none.
func SalaryRequired(fields ...string) error {
	if len(fields) == 0 {
		return nil
	}
	issues := make([]apperror.FieldIssue, 0, len(fields))
	for _, field := range fields {
		issues = append(issues, apperror.Field(field, apperror.ReasonRequired))
	}
	return apperror.Invalid("a salary range is required: "+strings.Join(fields, ", "), issues...)
}

// CheckSalary is the cross-field rule shared by create and the merged result of an edit.
func CheckSalary(min, max *int32) error {
	// A maximum of zero offers nothing.
	if max != nil && *max == 0 {
		return apperror.New(apperror.CodeJobPostingSalaryInvalid, "the salary must be more than 0").
			WithFields(apperror.Field("salary_max", apperror.ReasonOutOfRange))
	}
	if min != nil && max != nil && *min > *max {
		return ErrSalaryRange
	}
	return nil
}

// ErrDurationTooShort refuses a submission whose time limit leaves under a minute for each question.
var ErrDurationTooShort = apperror.New(apperror.CodeJobPostingDurationTooShort,
	"the interview needs at least one minute per question")

// Fields and reasons of an InputIssue.
const (
	FieldRequirements   = "requirements"
	FieldRefinementNote = "refinement_note"

	ReasonTooShort  = "too_short"
	ReasonNoLetter  = "no_letter"
	ReasonRepeated  = "repeated"
	ReasonContact   = "contact"
	ReasonInjection = "injection"
)

// InputIssue is the client-safe detail of JOB_POSTING_INPUT_INVALID: which free-text field was refused and
// why, so the form can highlight it. For a requirement, Index is its position in the submitted list. Neither
// the message nor the details echo the input, so a log line or a response never repeats refused text.
type InputIssue struct {
	Field  string `json:"field" enums:"requirements,refinement_note"`
	Index  *int   `json:"index,omitempty"`
	Reason string `json:"reason" enums:"too_short,no_letter,repeated,contact,injection"`
}

// InputInvalid builds the error for one refused field. Its details keep the top-level field, index and reason
// clients already read, plus the shared "fields" list (apperror.WithSingleField).
func InputInvalid(issue InputIssue) error {
	return apperror.New(apperror.CodeJobPostingInputInvalid, inputMessages[issue.Reason]).
		WithSingleField(apperror.FieldIssue{Field: issue.Field, Index: issue.Index, Reason: issue.Reason})
}

var inputMessages = map[string]string{
	ReasonTooShort:  "a requirement name must have at least 2 characters",
	ReasonNoLetter:  "a requirement name must contain at least one letter",
	ReasonRepeated:  "a requirement name must not be one character repeated",
	ReasonContact:   "a requirement name must not be a link, an e-mail address or a phone number",
	ReasonInjection: "this text looks like an instruction to the AI, not a job requirement; rewrite it",
}
