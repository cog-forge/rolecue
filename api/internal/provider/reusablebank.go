package provider

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideReusableBankRepository(pool *pgxpool.Pool) *repository.Repository {
	repo := repository.NewRepository(pool)
	// Signs questions that existed before the LSH index (and any left unsigned) in small batches, then exits.
	go repo.RunMaintenance(context.Background())
	return repo
}

func ProvideReusableBankService(repo *repository.Repository, cfg *config.Config) *service.Service {
	svc := service.NewService(repo)
	if classifier, err := ai.NewBankClassifier(context.Background(), cfg); err == nil && classifier != nil {
		svc.SetClassifier(classifier)
	}
	return svc
}

// ProvideReusableBankHandler also mounts the Question Bank 2.0 handler: it reuses the core service for every
// rule that already lives there and adds work items, labels, filters and entitlements on top.
func ProvideReusableBankHandler(svc *service.Service, pool *pgxpool.Pool) *handler.ReusableBankHandler {
	h := handler.NewReusableBankHandler(svc)
	qb := qbank2.NewService(pool, svc)
	svc.SetOptionPolicy(qb) // difficulty and question types are the account's own lists
	h.QB2 = handler.NewQBank2Handler(qb)
	return h
}
