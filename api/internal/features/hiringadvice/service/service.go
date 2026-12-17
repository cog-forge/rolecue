// Package service gives a Recruiter AI advice on an interviewed Application, only when they ask for it. A
// decision model (Clef) answers hire or not; a chat model writes the reasons from the evaluation. The advice
// is stored, so asking again costs nothing, and it never changes the Application: the Recruiter still makes
// the final decision.
package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"

	ed "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const (
	recruiterRole = "recruiter"
	// generateTimeout bounds one request: the decision call, the writer and the store.
	generateTimeout = 40 * time.Second
	// Caps on the evidence that goes to the models. The evaluator's own text is bounded the way any text
	// that came from a Candidate's answers is.
	maxMetrics       = 12
	maxQuestions     = 12
	maxCriteria      = 10
	maxFeedbackRunes = 300
	maxNameRunes     = 160
	maxSummaryRunes  = 800
	completedStatus  = "completed"
	interviewedState = "interviewed"
)

// Target is the Application as advice reads it, found only through a posting the Recruiter owns.
type Target struct {
	ApplicationStatus string
	PostingTitle      string
	// InterviewID is nil when the Application has no interview session.
	InterviewID *uuid.UUID
}

// Repository is the persistence contract.
type Repository interface {
	// Target returns domain.ErrApplicationNotFound for a missing Application, one that is not on the
	// posting, and a posting that is not the Recruiter's.
	Target(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID) (Target, error)
	// Get returns the stored advice, nil when there is none.
	Get(ctx context.Context, applicationID uuid.UUID) (*domain.Stored, error)
	// Save keeps the advice unless one is already stored, and returns what is stored.
	Save(ctx context.Context, advice domain.Stored) (domain.Stored, error)
	// RecordAccess writes the audit row of a Recruiter reading stored advice (KAN-296).
	RecordAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error
}

// Reports reads the evaluation report of an interview as the Recruiter may see it.
type Reports interface {
	Report(ctx context.Context, userID uuid.UUID, role string, interviewID uuid.UUID) (ed.Report, error)
}

// Advisor is the two models. Decide is the decision model; Explain is the chat model that writes the reasons
// of a verdict it cannot change.
type Advisor interface {
	Decide(ctx context.Context, evidence domain.Evidence) (domain.Decision, error)
	Explain(ctx context.Context, evidence domain.Evidence, decision domain.Decision) (domain.Explanation, error)
}

type Service struct {
	repository Repository
	reports    Reports
	advisor    Advisor
	budget     llmbudget.Guard
	now        func() time.Time
}

// New builds the service. A nil advisor means the feature is off: Get reports it unavailable and Generate
// refuses. A nil budget is allowed for the same reason the other LLM features allow it, but production wires
// one.
func New(repository Repository, reports Reports, advisor Advisor, budget llmbudget.Guard) (*Service, error) {
	if repository == nil || reports == nil {
		return nil, fmt.Errorf("hiring advice repository and reports are required")
	}
	return &Service{repository: repository, reports: reports, advisor: advisor, budget: budget, now: time.Now}, nil
}

// Get returns whether advice is available and the stored advice of the Application. It is also open after the
// final decision, so a Recruiter can read what the AI said.
func (s *Service) Get(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.State, error) {
	if role != recruiterRole {
		return domain.State{}, apperror.New(apperror.CodeForbidden, "only recruiters can read hiring advice")
	}
	target, err := s.repository.Target(ctx, recruiterID, postingID, applicationID)
	if err != nil {
		return domain.State{}, err
	}
	state := domain.State{Available: s.advisor != nil}
	stored, err := s.repository.Get(ctx, applicationID)
	if err != nil {
		return domain.State{}, err
	}
	if stored != nil {
		// Reading advice that summarizes the interview is audited, and fails closed: no audit row, no advice.
		if err := s.auditRead(ctx, recruiterID, applicationID, target); err != nil {
			return domain.State{}, err
		}
		state.Advice = &stored.Advice
	}
	return state, nil
}

// Generate asks the models for advice on an interviewed Application, once: a stored advice is returned as is.
// The daily LLM budget is charged one unit; it is given back when no advice came out.
func (s *Service) Generate(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID) (domain.Advice, error) {
	if role != recruiterRole {
		return domain.Advice{}, apperror.New(apperror.CodeForbidden, "only recruiters can ask for hiring advice")
	}
	// Ownership first: someone else's Application is not found whether or not the feature is on.
	target, err := s.repository.Target(ctx, recruiterID, postingID, applicationID)
	if err != nil {
		return domain.Advice{}, err
	}
	if s.advisor == nil {
		return domain.Advice{}, domain.ErrNotEnabled
	}
	stored, err := s.repository.Get(ctx, applicationID)
	if err != nil {
		return domain.Advice{}, err
	}
	if stored != nil {
		if err := s.auditRead(ctx, recruiterID, applicationID, target); err != nil {
			return domain.Advice{}, err
		}
		return stored.Advice, nil
	}
	if target.ApplicationStatus != interviewedState {
		return domain.Advice{}, domain.ErrNotInterviewed
	}
	evidence, err := s.evidence(ctx, recruiterID, role, target)
	if err != nil {
		return domain.Advice{}, err
	}
	if s.budget != nil {
		if err := s.budget.Consume(ctx, recruiterID); err != nil {
			return domain.Advice{}, err
		}
	}
	ctx, cancel := context.WithTimeout(ctx, generateTimeout)
	defer cancel()
	advice, model, err := s.compose(ctx, applicationID, evidence)
	if err == nil {
		var saved domain.Stored
		if saved, err = s.repository.Save(ctx, domain.Stored{Advice: advice, Model: model}); err == nil {
			return saved.Advice, nil
		}
	}
	s.release(ctx, recruiterID)
	return domain.Advice{}, err
}

// auditRead writes the audit row of a Recruiter reading stored advice. A fresh advice needs none: building it
// reads the report, which audits the read itself.
func (s *Service) auditRead(ctx context.Context, recruiterID, applicationID uuid.UUID, target Target) error {
	if target.InterviewID == nil {
		return nil
	}
	return s.repository.RecordAccess(ctx, recruiterID, applicationID, *target.InterviewID)
}

// compose gets the verdict, then the reasons. Only a failed decision is an error: when the writer fails or
// breaks the limits, the reasons are read from the scores and the verdict stands.
func (s *Service) compose(ctx context.Context, applicationID uuid.UUID, evidence domain.Evidence) (domain.Advice, string, error) {
	decision, err := s.advisor.Decide(ctx, evidence)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil && errors.Is(err, ctxErr) {
			return domain.Advice{}, "", ctxErr
		}
		logger.FromContext(ctx).Warn("hiring decision failed", logger.Op("hiringadvice.decide"),
			zap.String("application_id", applicationID.String()), logger.Cause(err))
		return domain.Advice{}, "", domain.ErrUnavailable
	}
	explanation, source := s.explain(ctx, applicationID, evidence, decision)
	return domain.Advice{
		ApplicationID: applicationID, Verdict: decision.Verdict, Confidence: math.Round(decision.Confidence*100) / 100,
		Summary: explanation.Summary, Strengths: explanation.Strengths, Concerns: explanation.Concerns,
		ExplanationSource: source, Source: domain.SourceAI, GeneratedAt: s.now().UTC(),
	}, decision.Model, nil
}

func (s *Service) explain(ctx context.Context, applicationID uuid.UUID, evidence domain.Evidence, decision domain.Decision) (domain.Explanation, domain.ExplanationSource) {
	written, err := s.advisor.Explain(ctx, evidence, decision)
	if err == nil {
		if written, err = domain.ValidateExplanation(written); err == nil {
			return written, domain.ExplainedByModel
		}
	}
	logger.FromContext(ctx).Warn("hiring advice writer failed, explaining from the scores",
		logger.Op("hiringadvice.explain"), zap.String("application_id", applicationID.String()), logger.Cause(err))
	return domain.ExplainFromScores(evidence), domain.ExplainedByScores
}

// release gives the budget unit back, detached: a client that hung up must not keep it taken.
func (s *Service) release(ctx context.Context, userID uuid.UUID) {
	if s.budget == nil {
		return
	}
	if err := s.budget.Release(context.WithoutCancel(ctx), userID); err != nil {
		logger.FromContext(ctx).Warn("llm budget reservation could not be released",
			logger.Op("hiringadvice.budget_release"), zap.String("user_id", userID.String()), logger.Cause(err))
	}
}

// evidence reads the interview's report and keeps what the models may see.
func (s *Service) evidence(ctx context.Context, recruiterID uuid.UUID, role string, target Target) (domain.Evidence, error) {
	if target.InterviewID == nil {
		return domain.Evidence{}, domain.ErrNotReady
	}
	report, err := s.reports.Report(ctx, recruiterID, role, *target.InterviewID)
	if err != nil {
		return domain.Evidence{}, err
	}
	if report.Status != completedStatus || report.OverallScore == nil {
		return domain.Evidence{}, domain.ErrNotReady
	}
	return evidenceFromReport(target.PostingTitle, report), nil
}

// evidenceFromReport keeps scores and the evaluator's feedback, cleaned and capped. It carries no Candidate
// name, e-mail, CV or transcript, and no quoted answer.
func evidenceFromReport(postingTitle string, r ed.Report) domain.Evidence {
	e := domain.Evidence{
		PostingTitle:      clip(postingTitle, maxNameRunes),
		OverallScore:      *r.OverallScore,
		AssignedQuestions: r.QuestionCount,
	}
	if r.EndReason != nil {
		e.EndReason = *r.EndReason
	}
	if r.InjectionFlagged != nil {
		e.InjectionFlagged = *r.InjectionFlagged
	}
	if r.Summary != nil {
		e.Summary = clip(*r.Summary, maxSummaryRunes)
	}
	e.Outcome = "legacy"
	if r.Scoring != nil {
		e.GradedQuestions = r.Scoring.GradedQuestions
		if r.Scoring.Outcome != nil {
			e.Outcome = *r.Scoring.Outcome
		}
	}
	for _, m := range r.Breakdown {
		if len(e.Metrics) == maxMetrics {
			break
		}
		e.Metrics = append(e.Metrics, domain.MetricEvidence{Name: clip(m.Name, maxNameRunes), Score: m.Score, Weight: m.Weight})
	}
	for _, q := range r.GradedQuestions {
		if len(e.Questions) == maxQuestions {
			break
		}
		question := domain.QuestionEvidence{Number: q.QuestionNumber, Status: q.Status, CountedAsZero: q.CountedAsZero, Total: q.Total}
		for _, c := range q.Criteria {
			if len(question.Criteria) == maxCriteria {
				break
			}
			feedback := ""
			if c.Feedback != nil {
				feedback = clip(*c.Feedback, maxFeedbackRunes)
			}
			question.Criteria = append(question.Criteria, domain.CriterionEvidence{
				Name: clip(c.Name, maxNameRunes), Metric: clip(c.MetricName, maxNameRunes),
				Points: c.Points, MaxPoints: c.MaxPoints, Feedback: feedback,
			})
		}
		e.Questions = append(e.Questions, question)
	}
	return e
}

func clip(text string, runes int) string {
	return textsafe.Truncate(textsafe.Clean(text), runes)
}
