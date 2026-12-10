package ai

import (
	"context"
	"math"
	"time"

	"github.com/cloudwego/eino/components/model"
	"go.uber.org/zap"

	"github.com/cog-forge/rolecue/api/internal/config"
	hd "github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	hp "github.com/cog-forge/rolecue/api/internal/features/hiringadvice/provider"
	hs "github.com/cog-forge/rolecue/api/internal/features/hiringadvice/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
)

const (
	// hiringTask names the decision step in attempt logs.
	hiringTask = "hiring_decision"
	// hiringQuestionID is the id of the one yes/no question asked; the reply must carry it.
	hiringQuestionID = "hire_candidate"
)

// HiringAdvisor is the two models behind the Recruiter's "Decide with AI" button. Clef decides whether to hire
// from the interview evaluation and owns the verdict. The evaluation chat route only writes the reasons for it
// and cannot change it. Unlike the follow-up decision there is no chat fallback for the verdict: a Recruiter
// who asked gets advice from the decision model or an honest failure, never a guess from another model.
type HiringAdvisor struct {
	clef      *clefClient
	threshold float64
	timeout   time.Duration
	writer    *TaskAdapter
}

var _ hs.Advisor = (*HiringAdvisor)(nil)

func newHiringAdvisor(clef *clefClient, threshold float64, timeout time.Duration, writer *TaskAdapter) *HiringAdvisor {
	return &HiringAdvisor{clef: clef, threshold: threshold, timeout: timeout, writer: writer}
}

// NewHiringAdvisor builds the advisor from config. It fails when the hiring decision route is off or the
// evaluation chat route cannot be built; the caller then runs without the feature.
func NewHiringAdvisor(ctx context.Context, cfg *config.Config) (*HiringAdvisor, error) {
	r := cfg.AI.HiringDecisionRoute()
	if r.Provider != config.DecisionProviderClef {
		return nil, errClefNotConfigured
	}
	writer, err := NewTaskAdapter(ctx, cfg, config.TaskEvaluation)
	if err != nil {
		return nil, err
	}
	client := newClefClient(cloudflareAPIBase, cfg.AI.CloudflareAccountID, cfg.AI.CloudflareAPIToken, r.Model, r.Timeout)
	return newHiringAdvisor(client, r.Threshold, r.Timeout, writer), nil
}

// Decide asks Clef whether to hire. The attempt log carries numbers only, never state or text.
func (a *HiringAdvisor) Decide(ctx context.Context, evidence hd.Evidence) (hd.Decision, error) {
	if err := ctx.Err(); err != nil {
		return hd.Decision{}, err
	}
	attemptCtx, cancel := context.WithTimeout(aiusage.WithTask(ctx, hiringTask), a.timeout)
	defer cancel()
	done := logger.Start(ctx, "llm.task_attempt", logger.String("provider", config.DecisionProviderClef),
		logger.String("task", hiringTask), logger.String("model", a.clef.model))
	q := hp.HiringDecisionQuestion()
	answers, usage, err := a.clef.yesProbabilities(attemptCtx, hp.State(evidence), map[string]ClefYesNo{
		hiringQuestionID: {Instructions: q.Instructions, Yes: q.Yes, No: q.No},
	})
	if err != nil && attemptCtx.Err() != nil && ctx.Err() == nil {
		err = context.DeadlineExceeded
	}
	fields := append(failureFields(err), logger.Int("input_tokens", usage.InputTokens), logger.Int("output_tokens", usage.OutputTokens))
	var decision hd.Decision
	if err == nil {
		p := answers[hiringQuestionID]
		decision = hd.Decision{Verdict: hd.VerdictFor(p, a.threshold), Confidence: p, Model: a.clef.model}
		fields = append(fields, zap.Float64("probability", math.Round(p*100)/100), zap.String("verdict", string(decision.Verdict)))
	}
	done(sanitizedFailure(err), fields...)
	return decision, err
}

// Explain has the evaluation chat route write the reasons of a verdict that is already decided. The reply is
// decoded and validated inside every provider attempt, so an unusable reply is retried or falls back to the
// next provider of the route; when none gives a usable one the service explains from the scores.
func (a *HiringAdvisor) Explain(ctx context.Context, evidence hd.Evidence, decision hd.Decision) (hd.Explanation, error) {
	return Run(aiusage.WithTask(ctx, "hiring_explanation"), a.writer.route, func(ctx context.Context, m model.BaseChatModel) (hd.Explanation, error) {
		explainer, err := hp.NewExplainer(m)
		if err != nil {
			return hd.Explanation{}, err
		}
		explanation, err := explainer.Explain(ctx, evidence, decision)
		if err == nil {
			explanation, err = hd.ValidateExplanation(explanation)
		}
		if a.writer.route.legacy {
			return explanation, err
		}
		return explanation, outputError(err)
	})
}
