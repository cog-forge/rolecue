package provider

import (
	"context"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	knowledgeservice "github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"

	"github.com/cog-forge/rolecue/api/internal/config"
	applicationservice "github.com/cog-forge/rolecue/api/internal/features/application/service"
	evaluationservice "github.com/cog-forge/rolecue/api/internal/features/evaluation/service"
	"github.com/cog-forge/rolecue/api/internal/features/interview/repository"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	setupservice "github.com/cog-forge/rolecue/api/internal/features/interviewsetup/service"
	roadmapservice "github.com/cog-forge/rolecue/api/internal/features/roadmap/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideInterviewRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

// ProvideInterviewService takes the question and follow-up limits from the interview config, hands
// completed sessions to the evaluation engine and decides follow-ups with the configured LLM. Without a
// usable LLM the API still starts and the interview asks core questions only. After a successful evaluation
// the results of a practice session are linked to Roadmap topics; that link can never fail the evaluation
// (KAN-350). A focused practice start tops up a topic through the Roadmap service (KAN-347). A new start
// re-checks the saved interview setup through the setup service (KAN-231). The Application service tells the
// Recruiter when a Candidate finishes a recruitment interview.
// The knowledge service answers reverse questions, and the interview service is the engine's reverse phase.
var (
	_ service.ReverseAnswerer = (*knowledgeservice.Service)(nil)
	_ runtime.ReverseSessions = (*service.Service)(nil)
)

func ProvideInterviewService(repo *repository.Repository, cfg *config.Config, scoring *evaluationservice.Scoring, budget llmbudget.Guard, roadmap *roadmapservice.Service, assessment *roadmapservice.AssessmentService, setup *setupservice.Service, settings bizsettings.Source, applications *applicationservice.Service, c cache.Store, knowledge *knowledgeservice.Service) (*service.Service, error) {
	svc, err := service.New(repo, service.Settings{
		QuestionLimit:          int32(cfg.Interview.QuestionLimit),
		DefaultProviderVoiceID: cfg.Interview.DefaultProviderVoiceID,
		FollowUpLimit:          int32(cfg.Interview.FollowUpLimit),
		FollowUpTimeout:        cfg.Interview.FollowUpTimeout,
		AbandonTimeout:         cfg.Jobs.AbandonedSessions.Timeout,
		EarlyStopRun:           cfg.Interview.EarlyStopRun,
	})
	if err != nil {
		return nil, err
	}
	svc.SetCache(c)
	svc.SetEvaluator(roadmapservice.NewEvaluateThenLink(scoring, assessment))
	// Each core question is graded when it ends; the evaluation then reuses the grade (KAN-393).
	svc.SetGradePreparer(scoring)
	svc.SetLLMBudget(budget)
	// Practice price, core question and follow-up limits and the abandon timeout follow the Admin settings.
	svc.SetSettingsSource(settings)
	// A new session starts only from a saved, ready setup (KAN-231); resuming one is never checked.
	svc.SetStartSetup(setup)
	// A focused practice start tops up a topic that has too few bank questions before it charges.
	svc.SetTopicTopUp(repo, roadmap)
	svc.SetApplicationNotifier(applications)
	// The reverse-question phase at the end of a session (KAN-416), answered by the Recruiter knowledge base.
	svc.SetReverse(knowledge, cfg.Interview.ReverseQuestionLimit)
	// The decider is wired whatever the startup limit is: an Admin can raise the follow-up limit later, and a
	// limit of zero already turns follow-ups off without asking the decider.
	decider, err := provideFollowUpDecider(cfg)
	if err != nil {
		if cfg.Interview.FollowUpLimit > 0 {
			logger.FromContext(context.Background()).Warn("Live interview follow-ups are off: the LLM is not usable", logger.Cause(err))
		}
	} else {
		svc.SetFollowUpDecider(decider)
	}
	// The steering signal of each core question (KAN-392) runs on the follow-up chat route. Without it only
	// skips count toward the early stop.
	if signaler, err := ai.NewTaskAdapter(context.Background(), cfg, config.TaskFollowUp); err == nil {
		svc.SetSignaler(signaler)
		// A practice Candidate's request to have a question explained uses the same live route (KAN-414).
		svc.SetClarifier(signaler)
	}
	return svc, nil
}

// provideFollowUpDecider routes decision and text together within the live time budget. With
// ai.follow_up_decision set, Clef decides and the chat route only words the question, falling back to the
// chat route deciding when Clef fails (KAN-274).
func provideFollowUpDecider(cfg *config.Config) (service.FollowUpDecider, error) {
	if cfg.AI.FollowUpDecisionRoute().Provider != "" {
		return ai.NewClefFollowUpDecider(context.Background(), cfg)
	}
	model, err := ai.NewTaskAdapter(context.Background(), cfg, config.TaskFollowUp)
	if err != nil {
		return nil, err
	}
	return model, nil
}

func ProvideInterviewHandler(svc *service.Service) *handler.InterviewHandler {
	return handler.NewInterviewHandler(svc)
}

// ProvideInterviewHandlers bundles every interview handler for the router.
func ProvideInterviewHandlers(
	sessions *handler.InterviewHandler,
	history *handler.InterviewHistoryHandler,
	report *handler.InterviewReportHandler,
	recording *handler.InterviewRecordingHandler,
	live *handler.InterviewLiveHandler,
	speechCheck *handler.SpeechCheckHandler,
	guidelines *handler.AdminGuidelinesHandler,
) *handler.InterviewHandlers {
	return handler.NewInterviewHandlers(sessions, history, report, recording, live, speechCheck, guidelines)
}
