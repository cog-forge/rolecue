package provider

import (
	accounthandler "github.com/cog-forge/rolecue/api/internal/features/account/handler"
	accountrepository "github.com/cog-forge/rolecue/api/internal/features/account/repository"
	accountservice "github.com/cog-forge/rolecue/api/internal/features/account/service"
	applicationservice "github.com/cog-forge/rolecue/api/internal/features/application/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAccountRepository(pool *pgxpool.Pool) *accountrepository.Repository {
	return accountrepository.NewRepository(pool)
}

func ProvideAccountService(repo *accountrepository.Repository, store storage.Store, applications *applicationservice.Service) *accountservice.Service {
	return accountservice.NewService(repo, store, applications)
}

func ProvideAccountHandler(svc *accountservice.Service) *accounthandler.Handler {
	return accounthandler.NewHandler(svc)
}
