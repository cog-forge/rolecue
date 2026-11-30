package provider

import (
	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/repository"
	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideRecruiterOverviewRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

func ProvideRecruiterOverviewService(repo *repository.Repository) (*service.Service, error) {
	return service.New(repo)
}

func ProvideRecruiterOverviewHandler(svc *service.Service) *handler.RecruiterOverviewHandler {
	return handler.NewRecruiterOverviewHandler(svc)
}
