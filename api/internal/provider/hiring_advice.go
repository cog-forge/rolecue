package provider

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/config"
	evalservice "github.com/cog-forge/rolecue/api/internal/features/evaluation/service"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/repository"
	"github.com/cog-forge/rolecue/api/internal/features/hiringadvice/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The evaluation Scoring service is the Report reader of the hiring advice.
var _ service.Reports = (*evalservice.Scoring)(nil)

func ProvideHiringAdviceRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

// ProvideHiringAdvisor builds the two models behind "Decide with AI" from ai.hiring_decision. Without a
// provider, or when the models cannot be built, it returns nil: the feature is then off and reports itself
// unavailable instead of stopping the server.
func ProvideHiringAdvisor(cfg *config.Config, log *logger.Logger) service.Advisor {
	if cfg.AI.HiringDecisionRoute().Provider == "" {
		return nil
	}
	advisor, err := ai.NewHiringAdvisor(context.Background(), cfg)
	if err != nil {
		log.Warn("hiring advice is off: its models could not be built", logger.Op("provider.hiring_advisor"), logger.Cause(err))
		return nil
	}
	return advisor
}

func ProvideHiringAdviceService(repo *repository.Repository, reports *evalservice.Scoring, advisor service.Advisor, budget llmbudget.Guard) (*service.Service, error) {
	return service.New(repo, reports, advisor, budget)
}

func ProvideHiringAdviceHandler(svc *service.Service) *handler.HiringAdviceHandler {
	return handler.NewHiringAdviceHandler(svc)
}
