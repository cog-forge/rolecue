package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	aicostrepository "github.com/cog-forge/rolecue/api/internal/features/aicost/repository"
	aicostservice "github.com/cog-forge/rolecue/api/internal/features/aicost/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAICostRepository(pool *pgxpool.Pool) *aicostrepository.Repository {
	return aicostrepository.NewRepository(pool)
}

func ProvideAICostAlerts(repo *aicostrepository.Repository) *aicostservice.Alerts {
	return aicostservice.NewAlerts(repo)
}

// ProvideAIUsageRecorder installs the process-wide recorder every provider adapter writes to (KAN-396).
func ProvideAIUsageRecorder(repo *aicostrepository.Repository, alerts *aicostservice.Alerts) *aiusage.Recorder {
	recorder := aiusage.NewRecorder(aicostservice.NewLedger(repo, alerts))
	aiusage.SetDefault(recorder)
	return recorder
}

// ProvideAICostHandler serves the Admin's view of the ledger.
func ProvideAICostHandler(cfg *config.Config, repo *aicostrepository.Repository, alerts *aicostservice.Alerts) *handler.AdminAICostHandler {
	return handler.NewAdminAICostHandler(aicostservice.NewReport(repo, alerts, cfg.App.Environment), alerts, aicostservice.NewConfig(repo, alerts))
}
