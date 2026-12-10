package provider

import (
	aicostrepository "github.com/cog-forge/rolecue/api/internal/features/aicost/repository"
	aicostservice "github.com/cog-forge/rolecue/api/internal/features/aicost/service"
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
