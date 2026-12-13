package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/repository"
	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/service"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideBusinessSettingsRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

// ProvideBusinessSettingsSource is the live source every service reads the business settings from: the saved
// version when an Admin saved one, otherwise the startup config and code defaults, through a short cache.
func ProvideBusinessSettingsSource(repo *repository.Repository, cfg *config.Config) *bizsettings.Cached {
	return bizsettings.NewCached(repo.Load, bizsettings.Defaults(cfg), 0)
}

// ProvideBusinessSettingsService refreshes the live source of this instance after every save.
func ProvideBusinessSettingsService(repo *repository.Repository, source *bizsettings.Cached, c cache.Store, qb *qbank2.Service) (*service.Service, error) {
	svc, err := service.New(repo, source.Defaults(), source)
	if err != nil {
		return nil, err
	}
	svc.SetCache(c)
	if qb != nil && qb.Ents != nil {
		svc.SetEntitlementInvalidator(qb.Ents)
	}
	return svc, nil
}

func ProvideBusinessSettingsHandler(svc *service.Service, source *bizsettings.Cached) *handler.AdminBusinessSettingsHandler {
	return handler.NewAdminBusinessSettingsHandler(svc, source)
}
