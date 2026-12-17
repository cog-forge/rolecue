package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/repository"
	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/service"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAccountsHandler(cfg *config.Config, pool *pgxpool.Pool, c cache.Store, qb *qbank2.Service, mail *email.Dispatcher) *handler.AccountsHandler {
	repo := repository.NewRepository(pool)
	repo.SetQuotaEvent(service.QuotaEvents(pool, c, mail))
	svc := service.New(repo, service.NewBetterAuthAdmin(cfg.Auth))
	svc.SetCache(c)
	if qb != nil && qb.Ents != nil {
		svc.SetEntitlementInvalidator(qb.Ents)
	}
	h := handler.NewAccountsHandler(svc)
	h.Quota = repo
	return h
}
