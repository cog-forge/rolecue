package provider

import (
	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/repository"
	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideRecruiterOverviewRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

func ProvideRecruiterOverviewService(repo *repository.Repository, c cache.Store) (*service.Service, error) {
	svc, err := service.New(repo)
	if err != nil {
		return nil, err
	}
	svc.SetCache(c)
	return svc, nil
}

func ProvideRecruiterOverviewHandler(svc *service.Service) *handler.RecruiterOverviewHandler {
	return handler.NewRecruiterOverviewHandler(svc)
}
