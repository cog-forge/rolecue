package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/evaluation/repository"
	"github.com/cog-forge/rolecue/api/internal/features/evaluation/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ProvideEvaluationRepository reads the session question limit from the interview config, the same value
// the interview start uses, so the coverage view of a weight change agrees with the sampler.
func ProvideEvaluationRepository(pool *pgxpool.Pool, cfg *config.Config, settings bizsettings.Source) *repository.Repository {
	return repository.NewRepository(pool, repository.WithQuestionLimit(cfg.Interview.QuestionLimit), repository.WithSettingsSource(settings))
}
func ProvideEvaluationService(cfg *config.Config, repo *repository.Repository, c cache.Store) (*service.Service, error) {
	svc, err := service.New(repo, cfg.Evaluation.WeightTotal)
	if err != nil {
		return nil, err
	}
	svc.SetCoverageReader(repo)
	svc.SetCache(c)
	return svc, nil
}

// ProvideEvaluationHandler also mounts the Recruiter's grade colours, stored beside the other scoring settings.
func ProvideEvaluationHandler(svc *service.Service, repo *repository.Repository) (*handler.EvaluationHandler, error) {
	bands, err := service.NewGradeBands(repo)
	if err != nil {
		return nil, err
	}
	h := handler.NewEvaluationHandler(svc)
	h.GradeBands = handler.NewGradeBandHandler(bands)
	return h, nil
}

func ProvideRubricService(repo *repository.Repository, c cache.Store) (*service.Rubrics, error) {
	svc, err := service.NewRubrics(repo)
	if err != nil {
		return nil, err
	}
	svc.SetCache(c)
	return svc, nil
}
func ProvideRubricHandler(svc *service.Rubrics) *handler.RubricHandler {
	return handler.NewRubricHandler(svc)
}
