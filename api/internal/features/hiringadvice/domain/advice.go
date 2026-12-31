// Package domain holds the AI hiring advice of an interviewed Application: the recommendation a Recruiter
// asks for on demand before the final decision. It is advice only; nothing here writes a decision.
package domain

import (
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// Verdict is the recommendation of the decision model.
type Verdict string

const (
	VerdictHire   Verdict = "hire"
	VerdictNoHire Verdict = "no_hire"
)

// ExplanationSource says who wrote the reasons. model: a chat model wrote them from the evaluation. scores:
// the chat model was unavailable, so they were composed from the scores alone.
type ExplanationSource string

const (
	ExplainedByModel  ExplanationSource = "model"
	ExplainedByScores ExplanationSource = "scores"
)

// Limits of the explanation a model may write. The same limits cap the stored text.
const (
	MaxSummaryRunes = 600
	MaxPoints       = 4
	MaxPointRunes   = 240
)

// Advice is the recommendation as the Recruiter sees it. Every word of it is model output or a score
// readout, never a Recruiter's judgement, and it is never shown to the Candidate.
type Advice struct {
	ApplicationID uuid.UUID `json:"application_id"`
	Verdict       Verdict   `json:"verdict" enums:"hire,no_hire"`
	// Confidence is the decision model's probability that the Candidate should be hired, 0 to 1 with two
	// decimals. The verdict is hire at or above the configured threshold.
	Confidence float64 `json:"confidence"`
	// Summary is one short paragraph: why the verdict follows from the interview.
	Summary   string   `json:"summary"`
	Strengths []string `json:"strengths"`
	Concerns  []string `json:"concerns"`
	// ExplanationSource is model, or scores when the chat model could not write the reasons.
	ExplanationSource ExplanationSource `json:"explanation_source" enums:"model,scores"`
	// Source is always "ai", so a client labels the block as machine output.
	Source      string    `json:"source" enums:"ai"`
	GeneratedAt time.Time `json:"generated_at"`
}

// State is what a Recruiter's screen reads before asking: whether the feature is on at all, and the advice
// already stored for the Application (null until the Recruiter asks).
type State struct {
	// Available is false when the server has no decision model configured; the client then hides the button.
	Available bool    `json:"available"`
	Advice    *Advice `json:"advice"`
}

// SourceAI marks machine-written advice.
const SourceAI = "ai"

// Evidence is what the models see: scores and the evaluator's own feedback, with no name, e-mail, CV or raw
// transcript of the Candidate.
type Evidence struct {
	PostingTitle      string
	OverallScore      float64
	Outcome           string
	EndReason         string
	AssignedQuestions int32
	GradedQuestions   int32
	InjectionFlagged  bool
	// Summary is the evaluator's one-paragraph summary of the interview.
	Summary   string
	Metrics   []MetricEvidence
	Questions []QuestionEvidence
}

// MetricEvidence is one session metric. Score is nil when no graded question assessed it.
type MetricEvidence struct {
	Name   string
	Score  *float64
	Weight *float64
}

// QuestionEvidence is one assigned core question with its criterion results.
type QuestionEvidence struct {
	Number int32
	Status string
	// CountedAsZero marks an unanswered question that lowered the overall.
	CountedAsZero bool
	Total         *float64
	Criteria      []CriterionEvidence
}

// CriterionEvidence is one graded criterion with the evaluator's reason for the points.
type CriterionEvidence struct {
	Name      string
	Metric    string
	Points    int32
	MaxPoints int32
	Feedback  string
}

// Decision is the verdict of the decision model.
type Decision struct {
	Verdict    Verdict
	Confidence float64
	// Model names the decision model, kept for audit.
	Model string
}

// Explanation is the reasons behind a verdict.
type Explanation struct {
	Summary   string
	Strengths []string
	Concerns  []string
}

// Stored is advice as the repository keeps it.
type Stored struct {
	Advice Advice
	Model  string
}

// VerdictFor turns the probability of hire into the verdict at a threshold.
func VerdictFor(probability, threshold float64) Verdict {
	if probability >= threshold {
		return VerdictHire
	}
	return VerdictNoHire
}

// ValidateExplanation trims an explanation and checks it against the limits. A model reply that breaks them
// is invalid output, so the caller falls back to ExplainFromScores.
func ValidateExplanation(e Explanation) (Explanation, error) {
	e.Summary = strings.TrimSpace(e.Summary)
	if e.Summary == "" || utf8.RuneCountInString(e.Summary) > MaxSummaryRunes {
		return Explanation{}, fmt.Errorf("summary must be 1 to %d characters", MaxSummaryRunes)
	}
	var err error
	if e.Strengths, err = validatePoints("strengths", e.Strengths); err != nil {
		return Explanation{}, err
	}
	if e.Concerns, err = validatePoints("concerns", e.Concerns); err != nil {
		return Explanation{}, err
	}
	return e, nil
}

func validatePoints(name string, points []string) ([]string, error) {
	if len(points) > MaxPoints {
		return nil, fmt.Errorf("%s has more than %d points", name, MaxPoints)
	}
	out := make([]string, 0, len(points))
	for _, point := range points {
		point = strings.TrimSpace(point)
		if point == "" || utf8.RuneCountInString(point) > MaxPointRunes {
			return nil, fmt.Errorf("a point of %s must be 1 to %d characters", name, MaxPointRunes)
		}
		out = append(out, point)
	}
	return out, nil
}

const (
	strongMetricScore = 70.0
	weakMetricScore   = 60.0
)

// ExplainFromScores writes the reasons from the metric scores alone, for when no chat model could. It names
// the strongest metrics at or above 70 and the weakest below 60 (or never assessed), and says nothing the
// scores do not show.
func ExplainFromScores(e Evidence) Explanation {
	scored := make([]MetricEvidence, 0, len(e.Metrics))
	var unassessed []string
	for _, m := range e.Metrics {
		if m.Score == nil {
			if m.Weight != nil && *m.Weight > 0 {
				unassessed = append(unassessed, m.Name)
			}
			continue
		}
		scored = append(scored, m)
	}
	sort.SliceStable(scored, func(i, j int) bool { return *scored[i].Score > *scored[j].Score })

	var strengths, concerns []string
	for _, m := range scored {
		if *m.Score >= strongMetricScore && len(strengths) < 2 {
			strengths = append(strengths, fmt.Sprintf("%s scored %.0f out of 100.", m.Name, *m.Score))
		}
	}
	for i := len(scored) - 1; i >= 0 && len(concerns) < 2; i-- {
		if *scored[i].Score < weakMetricScore {
			concerns = append(concerns, fmt.Sprintf("%s scored only %.0f out of 100.", scored[i].Name, *scored[i].Score))
		}
	}
	for _, name := range unassessed {
		if len(concerns) < MaxPoints {
			concerns = append(concerns, fmt.Sprintf("%s was not assessed by any graded question.", name))
		}
	}
	if e.InjectionFlagged && len(concerns) < MaxPoints {
		concerns = append(concerns, "The evaluation suspected an answer tried to steer the grading; review the answers.")
	}

	// The text never argues for or against the verdict: the scores alone cannot say why the decision model
	// leaned one way, and a sentence that contradicted it would mislead the Recruiter.
	return Explanation{
		Summary:   fmt.Sprintf("Overall interview score: %.0f out of 100. The AI writer was unavailable, so this lists the scores only.", e.OverallScore),
		Strengths: strengths,
		Concerns:  concerns,
	}
}

var (
	// ErrApplicationNotFound answers a missing Application, one that is not on the posting, and a posting that
	// is not the Recruiter's alike.
	ErrApplicationNotFound = apperror.New(apperror.CodeApplicationNotFound, "application not found")
	ErrNotReady            = apperror.New(apperror.CodeInterviewNotCompleted,
		"the interview has no completed evaluation with an overall score yet, so AI cannot advise on it")
	ErrNotInterviewed = apperror.New(apperror.CodeApplicationNotInterviewed,
		"AI advice is available for an application that has been interviewed and not yet decided")
	ErrNotEnabled  = apperror.New(apperror.CodeAIFeatureDisabled, "AI hiring advice is not enabled")
	ErrUnavailable = apperror.New(apperror.CodeAIServiceBusy,
		"the AI could not give advice right now; try again in a few minutes")
)
