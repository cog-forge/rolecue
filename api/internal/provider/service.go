package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/auth/repository"
	"github.com/cog-forge/rolecue/api/internal/features/auth/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAuthRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

func ProvideAuthService(cfg *config.Config, repo *repository.Repository, store cache.Store) service.AuthService {
	// Config validation already rejected an invalid grace timestamp; if one slips through, enforce with no grace.
	policy, _ := service.NewAdminMFAPolicy(cfg.Auth.AdminRequireMFA, cfg.Auth.AdminMFAGrace)
	policy.Required = cfg.Auth.AdminRequireMFA
	verifier := service.NewCachedVerifier(service.NewHTTPVerifier(cfg.Auth), store)
	return service.NewService(verifier, repo, service.WithAdminMFA(policy))
}
