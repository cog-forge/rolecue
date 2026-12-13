package provider

import (
	analyticshandler "github.com/cog-forge/rolecue/api/internal/features/analytics/handler"
	analyticsrepo "github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	analyticsservice "github.com/cog-forge/rolecue/api/internal/features/analytics/service"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAnalyticsRepository(pool *pgxpool.Pool) *analyticsrepo.Repository {
	return analyticsrepo.NewRepository(pool)
}

func ProvideAnalyticsService(repo *analyticsrepo.Repository) *analyticsservice.Service {
	return analyticsservice.NewService(repo)
}

func ProvideAnalyticsHandler(svc *analyticsservice.Service) *analyticshandler.Handler {
	return analyticshandler.NewHandler(svc)
}
