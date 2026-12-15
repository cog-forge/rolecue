package service

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

// AnswerModel writes a reply from the passages, or a general one without them (task reverse_answer).
type AnswerModel interface {
	Answer(ctx context.Context, in domain.ModelInput) (domain.Reply, error)
}

// queryEmbedTimeout bounds the embedding of a live question; the reply must fit a spoken turn.
const queryEmbedTimeout = 3 * time.Second

type answering struct {
	model         AnswerModel
	budget        llmbudget.Guard
	minSimilarity float64
	timeout       time.Duration
}

// SetAnswering turns on reverse-question replies. budget is charged one call per model call, to the payer named
// on each request; minSimilarity is gate 1; timeout bounds the model call.
func (s *Service) SetAnswering(model AnswerModel, budget llmbudget.Guard, minSimilarity float64, timeout time.Duration) {
	s.answer = &answering{model: model, budget: budget, minSimilarity: minSimilarity, timeout: timeout}
}

// AnswerRecruitment answers a Candidate's reverse question from the posting's approved documents. It never returns
// an error: every failure is the fixed line with its reason. Order: redirect check, embedding, hybrid retrieval,
// relevance gate, one model call, grounding gate (spec: Gates and fixed lines).
func (s *Service) AnswerRecruitment(ctx context.Context, payer, postingID uuid.UUID, question string) domain.Answer {
	answer, _ := s.answerRecruitment(ctx, payer, postingID, question)
	return answer
}

// answerRecruitment is AnswerRecruitment with the passages a grounded reply cited.
func (s *Service) answerRecruitment(ctx context.Context, payer, postingID uuid.UUID, question string) (domain.Answer, []domain.Hit) {
	answer, hits := s.answerFromDocuments(ctx, payer, postingID, question)
	var cited []domain.Hit
	for _, id := range answer.Citations {
		for _, h := range hits {
			if h.PassageID == id {
				cited = append(cited, h)
			}
		}
	}
	return answer, cited
}

func (s *Service) answerFromDocuments(ctx context.Context, payer, postingID uuid.UUID, question string) (domain.Answer, []domain.Hit) {
	question = strings.TrimSpace(question)
	if domain.Redirects(question) {
		return domain.Fixed(false, domain.FixedRedirect), nil
	}
	if s.answer == nil || s.ingest == nil {
		return domain.Fixed(false, domain.FixedProviderError), nil
	}
	embedCtx, cancel := context.WithTimeout(ctx, queryEmbedTimeout)
	vectors, err := s.ingest.embedder.Embed(embedCtx, []string{question})
	cancel()
	if err != nil || len(vectors) != 1 {
		s.logFailure(ctx, "embedding", err)
		return domain.Fixed(false, domain.FixedProviderError), nil
	}
	hits, err := s.Search(ctx, postingID, question, vectors[0])
	if err != nil {
		s.logFailure(ctx, "retrieval", err)
		return domain.Fixed(false, domain.FixedProviderError), nil
	}
	if len(hits) == 0 || domain.BestSimilarity(hits) < s.answer.minSimilarity {
		return domain.Fixed(false, domain.FixedLowRelevance), hits
	}
	reply, reason := s.callModel(ctx, payer, domain.ModelInput{Question: question, Passages: hits})
	if reason != "" {
		return domain.Fixed(false, reason), hits
	}
	if !reply.Answerable {
		return domain.Fixed(false, domain.FixedNotAnswerable), hits
	}
	given := make(map[uuid.UUID]bool, len(hits))
	for _, h := range hits {
		given[h.PassageID] = true
	}
	reply.Answer = strings.TrimSpace(reply.Answer)
	if !domain.Grounded(reply, given) {
		return domain.Fixed(false, domain.FixedInvalidOutput), hits
	}
	return domain.Answer{Text: reply.Answer, Source: domain.SourceGrounded, Citations: reply.Citations}, hits
}

// AnswerPractice answers a reverse question in a practice session: a short general answer about the role, with no
// documents. Outcome, pay and dates still get the fixed line.
func (s *Service) AnswerPractice(ctx context.Context, payer uuid.UUID, roleTitle, question string) domain.Answer {
	question = strings.TrimSpace(question)
	if domain.Redirects(question) {
		return domain.Fixed(true, domain.FixedRedirect)
	}
	if s.answer == nil {
		return domain.Fixed(true, domain.FixedProviderError)
	}
	reply, reason := s.callModel(ctx, payer, domain.ModelInput{Question: question, RoleTitle: roleTitle})
	if reason != "" {
		return domain.Fixed(true, reason)
	}
	if !reply.Answerable {
		return domain.Fixed(true, domain.FixedNotAnswerable)
	}
	answer := strings.TrimSpace(reply.Answer)
	if !domain.Short(answer) || !domain.CommitmentFree(answer) {
		return domain.Fixed(true, domain.FixedInvalidOutput)
	}
	return domain.Answer{Text: answer, Source: domain.SourceGeneral}
}

// callModel charges the payer's daily budget (unless there is none) and makes the one model call. A non-empty reason is a fixed line.
func (s *Service) callModel(ctx context.Context, payer uuid.UUID, in domain.ModelInput) (domain.Reply, string) {
	// A nil payer is a call nobody pays for out of a personal budget, such as the reverse question of a
	// recruitment interview the company already paid for; the per-session question cap bounds it.
	if s.answer.budget != nil && payer != uuid.Nil {
		if err := s.answer.budget.Consume(ctx, payer); err != nil {
			if llmbudget.IsExceeded(err) {
				return domain.Reply{}, domain.FixedBudget
			}
			s.logFailure(ctx, "budget", err)
			return domain.Reply{}, domain.FixedProviderError
		}
	}
	modelCtx, cancel := context.WithTimeout(ctx, s.answer.timeout)
	defer cancel()
	reply, err := s.answer.model.Answer(modelCtx, in)
	if errors.Is(err, domain.ErrInvalidReply) {
		s.logFailure(ctx, "answer model reply", err)
		return domain.Reply{}, domain.FixedInvalidOutput
	}
	if err != nil {
		s.logFailure(ctx, "answer model", err)
		return domain.Reply{}, domain.FixedProviderError
	}
	return reply, ""
}

func (s *Service) logFailure(ctx context.Context, stage string, err error) {
	logger.FromContext(ctx).Warn("reverse question answered with the fixed line", logger.Op("knowledge.answer"),
		logger.String("stage", stage), logger.Error(err))
}

// Preview is what a Candidate would hear for the question, with the passages the reply cited.
type Preview struct {
	domain.Answer
	Passages []domain.Hit
}

// Preview is the Recruiter's "Test it" box on the posting: the same pipeline as a session, charged to the
// Recruiter's own daily budget, stored nowhere.
func (s *Service) Preview(ctx context.Context, recruiterID uuid.UUID, role string, postingID uuid.UUID, question string) (Preview, error) {
	if role != recruiterRole {
		return Preview{}, domain.ErrForbidden
	}
	if _, err := s.repo.PostingDocuments(ctx, recruiterID, postingID); err != nil {
		return Preview{}, err
	}
	if !domain.QuestionValid(question) {
		return Preview{}, domain.ErrInvalidQuestion
	}
	answer, cited := s.answerRecruitment(ctx, recruiterID, postingID, question)
	return Preview{Answer: answer, Passages: cited}, nil
}
