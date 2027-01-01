package ai

import (
	"context"
	"errors"
	"time"

	"github.com/cloudwego/eino/components/model"
	"github.com/cog-forge/rolecue/api/internal/config"
	ed "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	ep "github.com/cog-forge/rolecue/api/internal/features/evaluation/provider"
	es "github.com/cog-forge/rolecue/api/internal/features/evaluation/service"
	id "github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	ip "github.com/cog-forge/rolecue/api/internal/features/interview/provider"
	is "github.com/cog-forge/rolecue/api/internal/features/interview/service"
	qd "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	qp "github.com/cog-forge/rolecue/api/internal/features/questionbank/provider"
	qs "github.com/cog-forge/rolecue/api/internal/features/questionbank/service"
	md "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	mp "github.com/cog-forge/rolecue/api/internal/features/roadmap/provider"
	ms "github.com/cog-forge/rolecue/api/internal/features/roadmap/service"
	rd "github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	rp "github.com/cog-forge/rolecue/api/internal/features/roleprofile/provider"
	rs "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmerr"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

type TaskAdapter struct {
	route *Route
	// topicCheck verifies the topic of each Roadmap bank question with Clef (KAN-384); nil means off.
	topicCheck *clefTopicCheck
	// retry overrides the generation retry policy; tests use it. Nil means generationRetry.
	retry *llmerr.Policy
}

const (
	// generationRetries is how many times one generation call (a topic proposal or one bank batch) is repeated
	// after a transient failure of the whole route: every provider of it failed with a timeout, a 429, a 5xx,
	// a network error or an unusable reply. Retries stay inside the call's absolute budget.
	generationRetries = 2
	// generationMinRemaining is the budget a repeat needs to have a chance: the route splits what is left
	// between its providers, so less than this cannot complete a call.
	generationMinRemaining = 8 * time.Second
)

// generationRetry is the retry policy of generation (KAN-382): bounded, backing off 1 s then 2 s, and never
// started when the budget has no room for it.
func (a *TaskAdapter) generationRetry() llmerr.Policy {
	if a.retry != nil {
		return *a.retry
	}
	return llmerr.Policy{
		MaxRetries:   generationRetries,
		Backoff:      llmerr.Exponential(time.Second, 4*time.Second),
		MinRemaining: generationMinRemaining,
		Retryable:    llmerr.TransientOrInvalid,
	}
}

// retried repeats one routed generation call under the generation policy. A legacy route keeps its single
// call: the service above it owns that retry.
func retried[T any](ctx context.Context, a *TaskAdapter, call func(context.Context) (T, error)) (T, error) {
	if a.route.legacy {
		return call(ctx)
	}
	policy := a.generationRetry()
	policy.OnRetry = func(retry int, err error) {
		logger.FromContext(ctx).Warn("llm generation call failed, retrying", logger.Op("ai.retry"),
			logger.String("task", string(a.route.task)), logger.Int("retry", retry), logger.String("reason", llmerr.Reason(err)))
	}
	return llmerr.Do(ctx, policy, call)
}

// NewTaskAdapter builds the adapter of one AI task. A question bank adapter also gets the Roadmap topic check
// (KAN-384); use NewTopicsAdapter for a caller that only proposes topics and never generates bank questions.
func NewTaskAdapter(ctx context.Context, cfg *config.Config, task config.Task) (*TaskAdapter, error) {
	r, err := NewRoute(ctx, cfg, task)
	if err != nil {
		return nil, err
	}
	adapter := &TaskAdapter{route: r}
	if task == config.TaskBank {
		adapter.topicCheck = newTopicCheckFromConfig(ctx, cfg)
	}
	return adapter, nil
}

// NewTopicsAdapter builds the question bank adapter for Roadmap topic generation. It shares the bank's route
// but not its topic check: that check only runs while bank questions are generated, which this adapter never
// does, so building it here would only repeat the startup warning of the check being off.
func NewTopicsAdapter(ctx context.Context, cfg *config.Config) (*TaskAdapter, error) {
	r, err := NewRoute(ctx, cfg, config.TaskBank)
	if err != nil {
		return nil, err
	}
	return &TaskAdapter{route: r}, nil
}

// outputError keeps transport errors classified, and marks decoder/domain failures uniformly.
func outputError(err error) error {
	if err == nil {
		return nil
	}
	if canFallback(err) || llmFailureReason(err) == "auth_rejected" || llmFailureReason(err) == "http_4xx" || errors.Is(err, context.Canceled) {
		return err
	}
	return errors.Join(ErrInvalidOutput, err)
}
func (a *TaskAdapter) Extract(ctx context.Context, jd string) (rd.ExtractionCandidate, error) {
	return Run(ctx, a.route, func(ctx context.Context, m model.BaseChatModel) (rd.ExtractionCandidate, error) {
		e, err := rp.New(m)
		if err != nil {
			return rd.ExtractionCandidate{}, err
		}
		c, err := e.Extract(ctx, jd)
		// A refusal is an answer, not bad output: the next provider is not asked to overrule it.
		if err == nil && rs.Refused(c) != nil {
			return c, nil
		}
		if err == nil {
			var structured rd.StructuredJD
			structured, err = rs.ValidateCandidate(c)
			if err == nil {
				var review rd.RoleReview
				review, err = rs.ValidateRoleReview(rs.ReviewFromExtraction(structured), false)
				if err == nil {
					err = rs.ValidateEvidence(review, jd)
				}
			}
		}
		if a.route.legacy {
			return c, err
		}
		return c, outputError(err)
	})
}

// GenerateTopics proposes the topics of a Learning Roadmap (KAN-343). Like every task it is one routed call:
// the reply is decoded and validated inside each provider attempt, so an unusable proposal is retried or falls
// back instead of reaching the caller.
func (a *TaskAdapter) GenerateTopics(ctx context.Context, in md.TopicInput) (md.TopicCandidate, error) {
	candidate, err := a.generateTopics(ctx, in)
	return candidate, a.ownBudgetExpired(ctx, err)
}

func (a *TaskAdapter) generateTopics(ctx context.Context, in md.TopicInput) (md.TopicCandidate, error) {
	if !a.route.legacy {
		// One budget for the proposal and its repeats, like a bank, so the topic step cannot take the time
		// the bank step needs inside the caller's deadline.
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, a.route.budget)
		defer cancel()
	}
	return retried(ctx, a, func(ctx context.Context) (md.TopicCandidate, error) {
		return a.generateTopicsOnce(ctx, in)
	})
}

func (a *TaskAdapter) generateTopicsOnce(ctx context.Context, in md.TopicInput) (md.TopicCandidate, error) {
	return Run(ctx, a.route, func(ctx context.Context, m model.BaseChatModel) (md.TopicCandidate, error) {
		g, err := mp.New(m)
		if err != nil {
			return md.TopicCandidate{}, err
		}
		c, err := g.GenerateTopics(ctx, in)
		if err == nil {
			_, err = ms.ValidateTopics(c)
		}
		if a.route.legacy {
			return c, err
		}
		return c, outputError(err)
	})
}
func (a *TaskAdapter) Decide(ctx context.Context, in id.FollowUpContext) (id.FollowUpProposal, error) {
	return a.followUp(ctx, in, ip.New)
}

// Word words a follow-up that a decision model already decided to ask (KAN-274): the same route, decoder and
// validator as Decide, with a prompt whose reply must ask.
func (a *TaskAdapter) Word(ctx context.Context, in id.FollowUpContext) (id.FollowUpProposal, error) {
	return a.followUp(ctx, in, ip.NewWording)
}

func (a *TaskAdapter) followUp(ctx context.Context, in id.FollowUpContext, build func(model.BaseChatModel) (*ip.EinoFollowUpDecider, error)) (id.FollowUpProposal, error) {
	return Run(ctx, a.route, func(ctx context.Context, m model.BaseChatModel) (id.FollowUpProposal, error) {
		d, err := build(m)
		if err != nil {
			return id.FollowUpProposal{}, err
		}
		p, err := d.Decide(ctx, in)
		if err == nil {
			err = is.ValidateFollowUp(&p, in)
		}
		if a.route.legacy {
			return p, err
		}
		return p, outputError(err)
	})
}

// Signal labels an ended core question with its steering signal (KAN-392) on the follow-up route. Its usage is
// counted as its own task, apart from the follow-up decisions.
func (a *TaskAdapter) Signal(ctx context.Context, in id.SignalContext) (id.Signal, error) {
	return Run(aiusage.WithTask(ctx, "interview_signal"), a.route, func(ctx context.Context, m model.BaseChatModel) (id.Signal, error) {
		s, err := ip.NewSignaler(m)
		if err != nil {
			return id.SignalNone, err
		}
		signal, err := s.Signal(ctx, in)
		if a.route.legacy {
			return signal, err
		}
		return signal, outputError(err)
	})
}

// Clarify rephrases an open practice question (KAN-414) on the follow-up route. Its usage is counted as its own
// task, apart from the follow-up decisions and the steering signal. The reply is decoded and guarded inside every
// provider attempt, so a rephrasing that leaks or repeats the question falls back to the next provider.
// An off-topic reply (KAN-419) is a successful attempt, so it never falls back to the next provider.
func (a *TaskAdapter) Clarify(ctx context.Context, in id.ClarifyInput) (id.Rephrase, error) {
	return Run(aiusage.WithTask(ctx, "interview_clarify"), a.route, func(ctx context.Context, m model.BaseChatModel) (id.Rephrase, error) {
		c, err := ip.NewClarifier(m)
		if err != nil {
			return id.Rephrase{}, err
		}
		text, err := c.Clarify(ctx, in)
		if a.route.legacy {
			return text, err
		}
		return text, outputError(err)
	})
}

// GradeQuestion grades one core question against its rubric (KAN-334). Each question is its own routed call:
// the reply is decoded and validated inside every provider attempt, so an unusable reply is retried or falls
// back, and one bad question never reruns the others.
func (a *TaskAdapter) GradeQuestion(ctx context.Context, in ed.QuestionGradeInput) (ed.QuestionGrade, error) {
	return Run(ctx, a.route, func(ctx context.Context, m model.BaseChatModel) (ed.QuestionGrade, error) {
		g, err := ep.NewGrader(m)
		if err != nil {
			return ed.QuestionGrade{}, err
		}
		candidate, err := g.Grade(ctx, in)
		var grade ed.QuestionGrade
		if err == nil {
			validate := es.ValidateQuestionGrade
			if es.LenientEvidence(ctx) {
				validate = es.ValidateLastGrade
			}
			grade, err = validate(in, candidate)
		}
		logRejectedGrade(ctx, err, in.QuestionPosition)
		err = outputError(err)
		// A routed chain classifies its failures itself. A legacy LLM_* route returns the raw error, and
		// without a reason the grading retry (and its lenient last attempt) never runs.
		if err != nil && a.route.legacy {
			err = errors.Join(&llmerr.Failure{Kind: llmFailureReason(err)}, err)
		}
		return grade, err
	})
}

// bankBatchSize caps one bank request at 10 questions for the gpt-oss providers and Azure Foundry. A batch
// must fit the provider's output limit and one attempt's share of the task budget. A Gemini-only chain
// keeps a single call.
func bankBatchSize(entries []routeEntry, count int) int {
	for _, entry := range entries {
		switch entry.config.Provider {
		case config.ProviderGroq, config.ProviderCloudflare, config.ProviderOpenRouter, config.ProviderBedrock, config.ProviderAzureFoundry:
			return min(count, 10)
		}
	}
	return count
}

func (a *TaskAdapter) Generate(ctx context.Context, in qd.GenerationInput, count int) (qd.GenerationCandidate, error) {
	candidate, err := a.generate(ctx, in, count)
	return candidate, a.ownBudgetExpired(ctx, err)
}

// ownBudgetExpired turns the running out of the route's own budget into the timeout it is. A bank or a topic step
// gives its whole generation one deadline of the route's budget, so when it passes while the chain was failing
// the error that comes back is a bare deadline; as a classified timeout it is a transient failure (a busy
// service) that a caller may repeat. The caller's own deadline or cancellation, and a legacy route, stay as they
// are. caller is the context the caller passed in, before the budget was applied.
func (a *TaskAdapter) ownBudgetExpired(caller context.Context, err error) error {
	if err != nil && !a.route.legacy && caller.Err() == nil && errors.Is(err, context.DeadlineExceeded) {
		return &providerFailure{reason: "timeout"}
	}
	return err
}

func (a *TaskAdapter) generate(ctx context.Context, in qd.GenerationInput, count int) (qd.GenerationCandidate, error) {
	if !a.route.legacy {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, a.route.budget)
		defer cancel()
	}
	// Legacy Gemini-only routing keeps the single-call route, but every output now passes the same domain
	// validators as the routed path (KAN-300).
	batchSize := bankBatchSize(a.route.entries, count)
	merged := qd.GenerationCandidate{Questions: []qd.GeneratedQuestion{}}
	// Questions the topic check dropped (KAN-384) are excluded from later batches like stored ones, so a refill
	// does not write them again. drops counts the batches that lost questions; it bounds the refills.
	var rejected []string
	drops := 0
	// The bank is filled until it holds count questions: a batch that lost off-topic or unusable questions
	// leaves the topics short, and the next batch owes them the difference (BatchQuotas). The loop ends because
	// every batch either adds at least half of what it asked for or uses one of the maxTopicRefills drops.
	for len(merged.Questions) < count {
		size := min(batchSize, count-len(merged.Questions))
		// A failed batch is repeated on its own: the batches already accepted stay in merged and are not asked
		// again, and nothing is stored before the complete bank is published.
		batch, err := retried(ctx, a, func(ctx context.Context) (qd.GenerationCandidate, error) {
			return Run(ctx, a.route, func(ctx context.Context, m model.BaseChatModel) (qd.GenerationCandidate, error) {
				g, err := qp.New(m)
				if err != nil {
					return qd.GenerationCandidate{}, err
				}
				batchIn, asked := in, size
				if len(in.Topics) > 0 {
					// A Roadmap bank is written in batches that each owe the topics still short of their quota,
					// so the distribution does not depend on one reply covering everything (KAN-344).
					batchIn.Topics = qd.BatchQuotas(in.Topics, qd.CountByTopic(merged.Questions), size)
					// Whole topics rarely add up to a full batch.
					asked = 0
					for _, topic := range batchIn.Topics {
						asked += topic.Quota
					}
				}
				c, err := g.GenerateBatch(ctx, batchIn, asked, append(append(append([]string{}, in.Existing...), merged.Contents()...), rejected...))
				proposed := len(c.Questions)
				if err == nil && len(in.Topics) > 0 {
					// One missing or broken question does not cost the batch: what is usable is kept and the next
					// batch owes the rest. Keeping at least half bounds how many batches a bank can take. A
					// legacy route has no fallback behind it and keeps the full count.
					minimum := (asked + 1) / 2
					if a.route.legacy {
						minimum = asked
					}
					c.Questions, err = qs.AcceptTopicBatch(in, merged.Questions, c.Questions, batchIn.Topics, minimum)
					if err == nil && len(c.Questions) < asked {
						logger.FromContext(ctx).Info("question bank batch kept in part", logger.Op("ai.question_bank.validate"),
							logger.Int("requested", asked), logger.Int("proposed", proposed), logger.Int("malformed", c.Unusable), logger.Int("kept", len(c.Questions)))
					}
				} else if err == nil {
					combined := qd.GenerationCandidate{Questions: append(append([]qd.GeneratedQuestion{}, merged.Questions...), c.Questions...)}
					var valid []qd.GeneratedQuestion
					valid, err = qs.ValidateGenerated(in, combined, len(merged.Questions)+size)
					if err == nil {
						c.Questions = valid[len(merged.Questions):]
					}
				}
				logRejectedBankOutput(ctx, err, len(merged.Questions), asked, proposed)
				if a.route.legacy {
					return c, err
				}
				return c, outputError(err)
			})
		})
		if err != nil {
			return qd.GenerationCandidate{}, err
		}
		kept, dropped := a.checkTopics(ctx, in.Topics, batch.Questions, drops)
		if len(dropped) > 0 {
			drops++
			rejected = append(rejected, dropped...)
		}
		merged.Questions = append(merged.Questions, kept...)
	}
	_, err := qs.ValidateGenerated(in, merged, count)
	if err == nil {
		// The distribution can only be judged on the complete bank, never on a batch of it.
		err = qs.ValidateBank(in, merged.Questions)
	}
	return merged, err
}

// logRejectedBankOutput records why a batch of generated questions was refused: the rule that failed and the
// counts, so an invalid_output from a provider can be diagnosed. The causes built by the decoder and the
// validators name rules and positions only; they never contain question or answer text.
func logRejectedBankOutput(ctx context.Context, err error, accepted, requested, proposed int) {
	var appErr *apperror.AppError
	if !errors.As(err, &appErr) || appErr == nil || appErr.Code != apperror.CodeInvalidQuestionGenerationOutput {
		return
	}
	logger.FromContext(ctx).Warn("question bank batch rejected", logger.Op("ai.question_bank.validate"),
		logger.Int("accepted", accepted), logger.Int("requested", requested), logger.Int("proposed", proposed), logger.Cause(err))
}

// logRejectedGrade records why a grading reply was refused: the rule that failed, never reply, answer, rubric
// or expected-answer text. The decoder and validator causes name rules and criterion keys only (KAN-334).
func logRejectedGrade(ctx context.Context, err error, question int32) {
	if err == nil {
		return
	}
	var appErr *apperror.AppError
	rule := ""
	switch {
	case es.IsInvalidGrade(err):
		rule = err.Error()
	case errors.As(err, &appErr) && appErr != nil && appErr.Err != nil && appErr.Message == ep.InvalidGradeMessage:
		rule = appErr.Err.Error()
	default:
		return
	}
	logger.FromContext(ctx).Warn("grading reply rejected", logger.Op("ai.evaluation.validate"),
		logger.Int("question_position", int(question)), logger.String("rule", rule))
}
