package provider

import (
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/repository"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideMarketplaceRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

func ProvideMarketplaceService(repo *repository.Repository, store storage.Store, settings bizsettings.Source) *service.Service {
	svc := service.New(repo, store)
	svc.SetSettingsSource(settings)
	svc.SetModelPreviewSource(store)
	return svc
}

func ProvideMarketplaceHandler(svc *service.Service) *handler.MarketplaceHandler {
	return handler.NewMarketplaceHandler(svc)
}
