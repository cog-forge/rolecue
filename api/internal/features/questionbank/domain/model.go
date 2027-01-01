package domain

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/google/uuid"
)

// A Recruiter may change the bank only while preparing the posting: pending, or rejected and being
// corrected for resubmission.
const (
	PostingPending  = "pending"
	PostingRejected = "rejected"
)

// MaxQuestionRunes is a technical guard on one question, not a product rule.
const MaxQuestionRunes = 1000

// Posting bank bounds (WS-1A Phase 2).
const (
	MaxQuestionBankSize = 100
	MaxGeneratePerCall  = 50
	MaxImportPerCall    = 50
	DefaultTopUpCount   = 5
)

// An expected answer has no length limit. The prompt still asks the model for about ExpectedAnswerPromptWords
// words, as guidance for generated answers. MaxExpectedAnswerWords and MaxExpectedAnswerRunes stay only because
// the SQL readiness predicates take them as parameters: they are the largest int32, so they never reject.
const (
	ExpectedAnswerPromptWords = 80
	MaxExpectedAnswerWords    = math.MaxInt32
	MaxExpectedAnswerRunes    = math.MaxInt32
)

// Bounds on the rubric catalog placed in the generation prompt (KAN-329). The catalog is the allowed set the
// model may choose from; it is capped so a Recruiter with many rubrics cannot inflate the prompt.
const (
	MaxPromptRubrics         = 20
	MaxPromptRubricCriteria  = 8
	MaxPromptRubricTextRunes = 1200
)

// Difficulty steps of a core question (KAN-412), the values of reusable_questions.difficulty. A question
// without a stated step is medium.
const (
	DifficultyEasy   = "easy"
	DifficultyMedium = "medium"
	DifficultyHard   = "hard"
)

// Difficulties lists the steps from easiest to hardest.
var Difficulties = []string{DifficultyEasy, DifficultyMedium, DifficultyHard}

// ParseDifficulty reads a step written by a person or a model: trimmed and case-insensitive. ok is false
// for anything that is not one of the three steps.
func ParseDifficulty(raw string) (string, bool) {
	value := strings.ToLower(strings.TrimSpace(raw))
	for _, step := range Difficulties {
		if value == step {
			return step, true
		}
	}
	return "", false
}

// DifficultyOrMedium is the step to store for a generated question: the model's step when it is one of the
// three, otherwise medium. A missing or odd label is not worth a retry of the whole batch.
func DifficultyOrMedium(raw string) string {
	if step, ok := ParseDifficulty(raw); ok {
		return step
	}
	return DifficultyMedium
}

// CoreQuestion is one row of a JD's current core-question bank. It is the shape the interview runtime reads
// through CurrentBank and carries no grading data, so nothing a Candidate-facing path touches can leak it.
type CoreQuestion struct {
	ID      uuid.UUID `json:"id"`
	Content string    `json:"content"`
}

// Grading issues a question can have (KAN-331). A question with no issue has a rubric the Recruiter may
// still use and a valid expected answer; a posting can be submitted and approved only when every question is
// like that.
const (
	IssueMissingRubric         = "missing_rubric"
	IssueRubricArchived        = "rubric_archived"
	IssueRubricUnavailable     = "rubric_unavailable"
	IssueMissingExpectedAnswer = "missing_expected_answer"
	IssueExpectedAnswerInvalid = "expected_answer_invalid"
	// IssueAnswerReview: the question was reworded and its reference answer was not.
	IssueAnswerReview = "answer_review"
)

// RubricState says whether a question's rubric can still be used: Active is false once the rubric is archived,
// Permitted is false when it is not a system rubric or one of the posting owner's own.
type RubricState struct {
	Active    bool
	Permitted bool
}

// BankQuestion is one question as the Recruiter sees it: the same id and content as CoreQuestion plus its
// grading setup (KAN-329, KAN-331). RubricID and ExpectedAnswer are null for questions generated before
// rubrics existed, added by hand, or generated when no allowed rubric fitted. GradingIssues lists why the
// question is not ready (empty when it is); GradingIncomplete is true while there is any. The server never
// treats an incomplete question as confirmed. Recruiter-only: never place it in a Candidate response.
type BankQuestion struct {
	Revision             string     `json:"revision"`
	ID                   uuid.UUID  `json:"id" format:"uuid"`
	Content              string     `json:"content"`
	Difficulty           string     `json:"difficulty" enums:"easy,medium,hard"`
	RubricID             *uuid.UUID `json:"rubric_id" format:"uuid"`
	ExpectedAnswer       *string    `json:"expected_answer"`
	GradingIncomplete    bool       `json:"grading_incomplete"`
	GradingIssues        []string   `json:"grading_issues"`
	SourceBankQuestionID *uuid.UUID `json:"source_bank_question_id" format:"uuid"`
	AdminComment         *string    `json:"admin_comment"`
	SavedInBank          bool       `json:"saved_in_bank"`
}

// ExpectedAnswerValid reports whether a stored expected answer is usable: it has any text at all.
func ExpectedAnswerValid(answer string) bool {
	return strings.TrimSpace(answer) != ""
}

// GradingIssuesOf derives the issues of a question in one place; the SQL readiness predicates of the posting
// submit and the Admin approval apply the same rules and are tested against this function.
func GradingIssuesOf(rubricID *uuid.UUID, state RubricState, expectedAnswer *string) []string {
	issues := []string{}
	switch {
	case rubricID == nil:
		issues = append(issues, IssueMissingRubric)
	case !state.Permitted:
		issues = append(issues, IssueRubricUnavailable)
	case !state.Active:
		issues = append(issues, IssueRubricArchived)
	}
	switch {
	case expectedAnswer == nil || strings.TrimSpace(*expectedAnswer) == "":
		issues = append(issues, IssueMissingExpectedAnswer)
	case !ExpectedAnswerValid(*expectedAnswer):
		issues = append(issues, IssueExpectedAnswerInvalid)
	}
	return issues
}

// NewBankQuestion builds the Recruiter's view of a question, deriving its grading issues.
// Revision hashes only the core editable fields so saving to the reusable Bank never invalidates open drafts.
func NewBankQuestion(id uuid.UUID, content, difficulty string, rubricID *uuid.UUID, state RubricState, expectedAnswer *string, answerReview ...bool) BankQuestion {
	issues := GradingIssuesOf(rubricID, state, expectedAnswer)
	if len(answerReview) > 0 && answerReview[0] {
		issues = append(issues, IssueAnswerReview)
	}
	q := BankQuestion{ID: id, Content: content, Difficulty: difficulty, RubricID: rubricID, ExpectedAnswer: expectedAnswer,
		GradingIncomplete: len(issues) > 0, GradingIssues: issues}
	revInput := struct {
		ID                uuid.UUID  `json:"id"`
		Content           string     `json:"content"`
		Difficulty        string     `json:"difficulty"`
		RubricID          *uuid.UUID `json:"rubric_id"`
		ExpectedAnswer    *string    `json:"expected_answer"`
		GradingIncomplete bool       `json:"grading_incomplete"`
		GradingIssues     []string   `json:"grading_issues"`
	}{
		ID: q.ID, Content: q.Content, Difficulty: q.Difficulty, RubricID: q.RubricID, ExpectedAnswer: q.ExpectedAnswer,
		GradingIncomplete: q.GradingIncomplete, GradingIssues: q.GradingIssues,
	}
	data, _ := json.Marshal(revInput)
	q.Revision = fmt.Sprintf("%x", sha256.Sum256(data))
	return q
}

// AnswerNeedsReview says whether a saved edit leaves the reference answer describing an older question.
// Rewording with the answer untouched does; writing a new answer, or saving the same one again without
// rewording (the Recruiter confirming it), settles it. No answer means there is nothing to review.
func AnswerNeedsReview(was, contentChanged, gradingChanged, answerSent bool, before, after *string) bool {
	if after == nil || strings.TrimSpace(*after) == "" {
		return false
	}
	same := before != nil && *before == *after
	if contentChanged && same {
		return true
	}
	// The scoring form always resends the answer, so a save that changes another grading field is not a
	// confirmation of it.
	if answerSent && (!same || !gradingChanged) {
		return false
	}
	return was
}

// Bank is a Recruiter's view of a posting's bank. Editable and the limits come from the server, so
// the screen never guesses whether the bank is locked or how long a question may be.
type Bank struct {
	MaxExpectedAnswerLength     int            `json:"max_expected_answer_length"`
	MaxExpectedAnswerWords      int            `json:"max_expected_answer_words"`
	ExpectedAnswerGuidanceWords int            `json:"expected_answer_guidance_words"`
	MaxBulkQuestions            int            `json:"max_bulk_questions"`
	Questions                   []BankQuestion `json:"questions"`
	PostingStatus               string         `json:"posting_status"`
	Editable                    bool           `json:"editable"`
	MaxQuestionLength           int            `json:"max_question_length"`
	MaxBankSize                 int            `json:"max_bank_size"`
	// GenerationSize is how many questions Generate writes; 0 means generation is not configured.
	GenerationSize      int        `json:"generation_size"`
	TargetQuestionCount *int32     `json:"target_question_count"`
	LevelID             *uuid.UUID `json:"level_id" format:"uuid"`
	// ReviewSubmitted is true once the Recruiter sent the posting to the Admin queue. Changing a question after
	// that withdraws the submission, so the Recruiter submits again (KAN-331).
	ReviewSubmitted   bool       `json:"review_submitted"`
	ReviewWithdrawnAt *time.Time `json:"review_withdrawn_at"`
	// GradingReady is true when the bank is not empty and every question is complete; only then can the posting
	// be submitted. GradingIncompleteCount is how many questions are not.
	GradingReady           bool `json:"grading_ready"`
	GradingIncompleteCount int  `json:"grading_incomplete_count"`
	// Coverage says whether the bank can cover every active metric within the session question limit
	// (KAN-377); the posting cannot be submitted or approved while it does not pass.
	Coverage *evaluationdomain.CoverageReport `json:"coverage"`
	// DifficultyGaps are the active metrics the bank covers but not at every difficulty step (KAN-412). It is
	// a hint, never a gate: the adaptive interview (KAN-394) can only move to a step the bank has.
	DifficultyGaps []DifficultyGap `json:"difficulty_gaps"`
}

// DifficultyGap is one metric the bank covers with too few steps: Missing lists the steps no question with
// rubric criteria for the metric has, easiest first.
type DifficultyGap struct {
	MetricID   uuid.UUID `json:"metric_id" format:"uuid"`
	MetricName string    `json:"metric_name"`
	Missing    []string  `json:"missing" enums:"easy,medium,hard"`
}

// MetricDifficulties is the steps the bank's questions have for one metric they have rubric criteria for.
type MetricDifficulties struct {
	MetricID     uuid.UUID
	MetricName   string
	Difficulties []string
}

// DifficultyGapsOf keeps the metrics in active that miss at least one step, in the order given. A metric
// with no question at all is not a gap here: the coverage report already names it as missing.
func DifficultyGapsOf(metrics []MetricDifficulties, active []uuid.UUID) []DifficultyGap {
	isActive := make(map[uuid.UUID]bool, len(active))
	for _, id := range active {
		isActive[id] = true
	}
	gaps := []DifficultyGap{}
	for _, metric := range metrics {
		if !isActive[metric.MetricID] {
			continue
		}
		have := make(map[string]bool, len(metric.Difficulties))
		for _, step := range metric.Difficulties {
			have[step] = true
		}
		missing := []string{}
		for _, step := range Difficulties {
			if !have[step] {
				missing = append(missing, step)
			}
		}
		if len(missing) > 0 {
			gaps = append(gaps, DifficultyGap{MetricID: metric.MetricID, MetricName: metric.MetricName, Missing: missing})
		}
	}
	return gaps
}

// BankMutation is what a bank-wide write returns (generate, bulk rubric): the questions it wrote and the
// coverage of the bank afterwards. Coverage is null only when it could not be read after the write; the
// write itself succeeded, and the bank view carries the coverage.
type BankMutation struct {
	Questions         []BankQuestion                   `json:"questions"`
	Coverage          *evaluationdomain.CoverageReport `json:"coverage"`
	ReviewSubmitted   bool                             `json:"review_submitted"`
	ReviewWithdrawnAt *time.Time                       `json:"review_withdrawn_at"`
}

// QuestionMutation is what a single-question write returns: the question, flattened as before, plus the
// coverage of the bank after the write (null when it could not be read).
type QuestionMutation struct {
	BankQuestion
	Coverage          *evaluationdomain.CoverageReport `json:"coverage"`
	ReviewSubmitted   bool                             `json:"review_submitted"`
	ReviewWithdrawnAt *time.Time                       `json:"review_withdrawn_at"`
}

// ImportFromBankRequest carries 1 to 50 private Question Bank IDs to snapshot into a posting.
type ImportFromBankRequest struct {
	QuestionIDs []uuid.UUID `json:"question_ids"`
}

// ImportFromBankResult summarizes an atomic import from the Recruiter's private Question Bank into a posting.
type ImportFromBankResult struct {
	Questions               []BankQuestion                   `json:"questions"`
	Imported                int                              `json:"imported"`
	SkippedAlreadyInPosting int                              `json:"skipped_already_in_posting"`
	SkippedNotReady         int                              `json:"skipped_not_ready"`
	ReviewSubmitted         bool                             `json:"review_submitted"`
	ReviewWithdrawnAt       *time.Time                       `json:"review_withdrawn_at"`
	Coverage                *evaluationdomain.CoverageReport `json:"coverage"`
}

// Posting is the part of a Job Posting the bank needs: its JD and its lifecycle status.
type Posting struct {
	JDID                uuid.UUID
	LevelID             *uuid.UUID
	Status              string
	ReviewSubmitted     bool
	ReviewWithdrawnAt   *time.Time
	TargetQuestionCount *int32
}

// Editable reports whether the posting's bank may still change.
func (p Posting) Editable() bool { return p.Status == PostingPending || p.Status == PostingRejected }

// ConfirmedRequirement is one confirmed requirement of a JD, used only as generation input.
type ConfirmedRequirement struct {
	Name         string  `json:"name"`
	Target       string  `json:"target"`
	Type         string  `json:"type"`
	EvidenceText *string `json:"evidence_text"`
}

// SeniorityLevel is the JD's level (job_descriptions.level_id -> levels). It describes the whole
// job description, so it is not part of a single requirement.
type SeniorityLevel struct {
	Name        string  `json:"name"`
	Description *string `json:"description"`
}

// RubricOptionCriterion is one criterion of an allowed rubric, summarized for the prompt.
type RubricOptionCriterion struct {
	Name      string `json:"name"`
	Metric    string `json:"metric"`
	MaxPoints int32  `json:"max_points"`
	// MetricID backs the coverage check of a generated bank (KAN-377); it is never placed in the prompt.
	MetricID uuid.UUID `json:"-"`
}

// RubricOption is one rubric the model may choose for a question: an active system template or an active
// rubric of the posting's owner. Its text is written by Admins and Recruiters, so it is untrusted data.
type RubricOption struct {
	ID           uuid.UUID
	Name         string
	Description  string
	QuestionType string
	Criteria     []RubricOptionCriterion
}

// MetricIDs lists the distinct metrics the rubric has criteria for.
func (r RubricOption) MetricIDs() []uuid.UUID {
	out := make([]uuid.UUID, 0, len(r.Criteria))
	seen := make(map[uuid.UUID]bool, len(r.Criteria))
	for _, criterion := range r.Criteria {
		if criterion.MetricID != uuid.Nil && !seen[criterion.MetricID] {
			seen[criterion.MetricID] = true
			out = append(out, criterion.MetricID)
		}
	}
	return out
}

// GenerationInput is everything the generator may use to write the bank. The seniority level and
// the refinement note both come from the JD itself. Grading is true for a Recruiter's posting: the model
// then also returns a rubric choice and an expected answer per question, and Rubrics is the only set of
// rubric ids it may choose from (possibly empty). Grading is false for a Candidate's practice bank, which
// keeps the question-only contract.
type GenerationInput struct {
	Seniority      SeniorityLevel
	Requirements   []ConfirmedRequirement
	RefinementNote string
	Grading        bool
	Rubrics        []RubricOption
	// ActiveMetrics are the metrics the generated bank must be able to cover (KAN-377, KAN-378): the active
	// metrics of the posting being generated for, or the whole catalog for a practice bank. The service
	// reads them; they are not part of the prompt.
	ActiveMetrics []uuid.UUID
	// Topics are the Roadmap topics a practice bank must be mapped to (KAN-344): every generated question
	// names exactly one of them, and each needs at least MinQuestionsPerTopic distinct questions. Empty for a
	// Recruiter's posting bank and for a bank without a Roadmap, which keep the topic-free contract.
	Topics []RoadmapTopic
	// Size, when positive, is how many questions this call writes instead of the configured bank size (a top-up of
	// one topic). Existing are bank questions already stored, given to the model as data so it writes new ones; a
	// proposed question equal to one of them is dropped by validation.
	Size     int
	Existing []string
	// FocusRequirements, when set, are the requirement names a posting top-up writes its questions for, least
	// covered first. PromptExisting then replaces Existing in the prompt with the stored questions about them;
	// validation still compares against all of Existing.
	FocusRequirements []string
	PromptExisting    []string
	// ExistingCoverage holds the metric IDs already covered by existing posting questions so top-up
	// coverage checks evaluate existing + new together.
	ExistingCoverage []evaluationdomain.CoverageQuestion
	// UncoveredMetricNames hints which Evaluation Areas are still uncovered on a posting top-up.
	UncoveredMetricNames []string
	// DuplicateThreshold is the token similarity from which a question counts as a near duplicate of an
	// earlier one and is dropped (KAN-384). Zero means DefaultDuplicateThreshold; above 1 only exact
	// duplicates are dropped. The service stamps it from config once, so every pass uses the same value.
	DuplicateThreshold float64
	// MinPerTopic is the fewest distinct questions each topic of a Roadmap bank needs in this generation; zero
	// means MinQuestionsPerTopic. The service stamps the live business setting here.
	MinPerTopic int
}

// DefaultDuplicateThreshold is the token similarity (Jaccard over informative tokens) from which two
// questions are near duplicates (KAN-384).
const DefaultDuplicateThreshold = 0.7

// ErrBankInUse means the practice bank cannot be replaced because the profile already has an interview: its
// questions are the history of those sessions.
var ErrBankInUse = errors.New("the practice question bank is used by an interview")

// MinQuestionsPerTopic is the product rule that a Roadmap topic needs five distinct questions in the bank to
// be achievable (Learning Roadmap spec, rule 8).
const MinQuestionsPerTopic = 5

// RoadmapTopic is one topic of the Roadmap, with the id the backend assigned. Quota is how many questions the
// model is asked to write for it in this call. Title and Description were generated from an untrusted job
// description, so the prompt treats them as data.
type RoadmapTopic struct {
	ID          uuid.UUID
	Title       string
	Description string
	Quota       int
}

// PracticeBankSize is how many questions a practice bank is generated with: the configured size, raised to
// MinQuestionsPerTopic per topic when that is more, so a bank is always large enough for the distribution rule
// to be satisfiable. The configured size alone guarantees nothing per topic.
func PracticeBankSize(configured, topics, minPerTopic int) int {
	return max(configured, minPerTopic*topics)
}

// MinPerTopicOrDefault is the per-topic minimum this generation enforces: the live setting the service stamped
// on the input, or the product default when none was.
func (in GenerationInput) MinPerTopicOrDefault() int {
	if in.MinPerTopic > 0 {
		return in.MinPerTopic
	}
	return MinQuestionsPerTopic
}

// BalancedQuotas spreads size questions over the topics as evenly as possible; the earlier (more important)
// topics take the remainder. The topics are copied.
func BalancedQuotas(topics []RoadmapTopic, size int) []RoadmapTopic {
	out := append([]RoadmapTopic(nil), topics...)
	if len(out) == 0 {
		return out
	}
	for i := range out {
		out[i].Quota = size / len(out)
		if i < size%len(out) {
			out[i].Quota++
		}
	}
	return out
}

// BatchQuotas picks the topics and counts of the next batch of at most size questions: topics still short of
// their Quota (have counts the questions already written per topic), most missing first. A topic is asked for
// whole when it fits, so the model writes its questions side by side instead of starting from the same basics in
// every batch; only a topic missing more than size is split. It returns the allotment of each topic in Quota.
func BatchQuotas(topics []RoadmapTopic, have map[uuid.UUID]int, size int) []RoadmapTopic {
	short := make([]RoadmapTopic, 0, len(topics))
	for _, topic := range topics {
		if topic.Quota -= have[topic.ID]; topic.Quota > 0 {
			short = append(short, topic)
		}
	}
	slices.SortStableFunc(short, func(a, b RoadmapTopic) int { return b.Quota - a.Quota })
	out := make([]RoadmapTopic, 0, len(short))
	room := size
	for _, topic := range short {
		if len(out) == 0 {
			topic.Quota = min(topic.Quota, size)
		}
		if topic.Quota <= room {
			room -= topic.Quota
			out = append(out, topic)
		}
	}
	return out
}

// CountByTopic counts questions per topic id; questions without a topic are ignored.
func CountByTopic(questions []GeneratedQuestion) map[uuid.UUID]int {
	counts := make(map[uuid.UUID]int)
	for _, question := range questions {
		if question.TopicID != nil {
			counts[*question.TopicID]++
		}
	}
	return counts
}

// GeneratedQuestion is one proposed question. RubricID and ExpectedAnswer are set only in grading mode;
// a nil RubricID means "no suitable rubric", a nil ExpectedAnswer means none is stored (the provider always
// sets a non-nil value for what the model returned; validation clears it when screening rejects the text).
type GeneratedQuestion struct {
	Content string
	// Difficulty is the step the model proposed, already one of the three (the provider reads an odd or
	// missing label as medium). Empty is stored as medium.
	Difficulty     string
	RubricID       *uuid.UUID
	ExpectedAnswer *string
	// TopicID is the one Roadmap topic the question belongs to; set only when the input carries topics.
	TopicID *uuid.UUID
}

// GenerationCandidate is an untrusted proposal from the model. Only service validation turns it
// into stored questions.
type GenerationCandidate struct {
	Questions []GeneratedQuestion
	// Unusable counts the malformed questions a Roadmap batch left out; the other questions are still used.
	Unusable int
}

// Contents lists the question texts, in order.
func (c GenerationCandidate) Contents() []string {
	out := make([]string, 0, len(c.Questions))
	for _, q := range c.Questions {
		out = append(out, q.Content)
	}
	return out
}

// CandidateOf wraps plain question texts as a candidate without grading data.
func CandidateOf(contents ...string) GenerationCandidate {
	c := GenerationCandidate{Questions: make([]GeneratedQuestion, 0, len(contents))}
	for _, content := range contents {
		c.Questions = append(c.Questions, GeneratedQuestion{Content: content})
	}
	return c
}

// QuestionPatch distinguishes omitted fields from explicit null clears. The revision is a
// content digest, not a stored version; compare it while holding the posting lock.
type QuestionPatch struct {
	Content           *string
	Difficulty        *string
	SetRubric         bool
	RubricID          *uuid.UUID
	SetExpectedAnswer bool
	ExpectedAnswer    *string
	PreviousRevision  string
}

const MaxBulkQuestions = 100

type BulkRubricRequest struct {
	QuestionIDs       []uuid.UUID          `json:"question_ids"`
	RubricID          uuid.UUID            `json:"rubric_id"`
	PreviousRevisions map[uuid.UUID]string `json:"previous_revisions"`
}
