package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	accounthandler "github.com/cog-forge/rolecue/api/internal/features/account/handler"
	accountrepository "github.com/cog-forge/rolecue/api/internal/features/account/repository"
	accountservice "github.com/cog-forge/rolecue/api/internal/features/account/service"
	applicationservice "github.com/cog-forge/rolecue/api/internal/features/application/service"
	authservice "github.com/cog-forge/rolecue/api/internal/features/auth/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAccountRepository(pool *pgxpool.Pool) *accountrepository.Repository {
	return accountrepository.NewRepository(pool)
}

// ProvideAccountService gives account erasure the Application service, which closes and refunds the postings
// whose last live Application the erased Candidate owned.
func ProvideAccountService(repo *accountrepository.Repository, store storage.Store, applications *applicationservice.Service,
	cfg *config.Config, dispatcher *email.Dispatcher) *accountservice.Service {
	// A nil *Service stored in the interface would not be nil, so the settler is left unset instead.
	var settler accountservice.PostingSettler
	if applications != nil {
		settler = applications
	}
	// Erasure asks the auth service to prove identity again (password, authenticator code or a fresh sign-in).
	svc := accountservice.NewService(repo, store, settler, authservice.NewHTTPVerifier(cfg.Auth))
	if dispatcher != nil {
		svc.SetMailer(dispatcher)
	}
	return svc
}

func ProvideAccountHandler(svc *accountservice.Service) *accounthandler.Handler {
	return accounthandler.NewHandler(svc)
}
