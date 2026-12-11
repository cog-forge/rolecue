package provider

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideReusableBankRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

func ProvideReusableBankService(repo *repository.Repository, cfg *config.Config) *service.Service {
	svc := service.NewService(repo)
	if classifier, err := ai.NewBankClassifier(context.Background(), cfg); err == nil && classifier != nil {
		svc.SetClassifier(classifier)
	}
	return svc
}

func ProvideReusableBankHandler(svc *service.Service) *handler.ReusableBankHandler {
	return handler.NewReusableBankHandler(svc)
}
