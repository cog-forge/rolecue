package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/repository"
	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/service"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAccountsHandler(cfg *config.Config, pool *pgxpool.Pool, c cache.Store, qb *qbank2.Service) *handler.AccountsHandler {
	svc := service.New(repository.NewRepository(pool), service.NewBetterAuthAdmin(cfg.Auth))
	svc.SetCache(c)
	if qb != nil && qb.Ents != nil {
		svc.SetEntitlementInvalidator(qb.Ents)
	}
	return handler.NewAccountsHandler(svc)
}
