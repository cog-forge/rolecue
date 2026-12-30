package provider

import (
	analyticshandler "github.com/cog-forge/rolecue/api/internal/features/analytics/handler"
	analyticsrepo "github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	analyticsservice "github.com/cog-forge/rolecue/api/internal/features/analytics/service"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAnalyticsRepository(pool *pgxpool.Pool) *analyticsrepo.Repository {
	return analyticsrepo.NewRepository(pool)
}

func ProvideAnalyticsService(repo *analyticsrepo.Repository, qb *qbank2.Service) *analyticsservice.Service {
	svc := analyticsservice.NewService(repo)
	if qb != nil && qb.Ents != nil {
		svc.SetEntitlementReader(qb.Ents)
	}
	return svc
}

func ProvideAnalyticsHandler(svc *analyticsservice.Service) *analyticshandler.Handler {
	return analyticshandler.NewHandler(svc)
}
