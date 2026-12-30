package provider

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	walletrepo "github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	walletsvc "github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/fxrate"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideWalletRepository(pool *pgxpool.Pool) *walletrepo.Repository {
	return walletrepo.NewRepository(pool)
}

func ProvidePayOSClient(cfg *config.Config) *payos.Client {
	return payos.MustNewClientWithOptions(&payos.Options{
		ClientId:    cfg.PayOS.ClientID,
		ApiKey:      cfg.PayOS.APIKey,
		ChecksumKey: cfg.PayOS.ChecksumKey,
		Timeout:     cfg.PayOS.Timeout,
		MaxRetries:  cfg.PayOS.MaxRetries,
	})
}

// ProvideWalletService emails the owner of a top-up when it succeeds, fails or is cancelled, through the
// shared dispatcher. A template left blank disables that one notice.
func ProvideWalletService(repo *walletrepo.Repository, payosClient *payos.Client, dispatcher *email.Dispatcher, cfg *config.Config, pool *pgxpool.Pool) (*walletsvc.Service, error) {
	svc := walletsvc.NewService(repo, payosClient)
	svc.SetRates(fxrate.New(fxrate.FeedsNamed(cfg.PayOS.FXFeeds), func(ctx context.Context) (float64, error) {
		var rate float64
		err := pool.QueryRow(ctx, "SELECT vnd_per_usd::float8 FROM public.ai_fx_rates WHERE effective_at <= now() ORDER BY effective_at DESC LIMIT 1").Scan(&rate)
		return rate, err
	}))
	e := cfg.Email
	if err := svc.SetNotices(dispatcher, cfg.Auth.PublicURL, walletsvc.NoticeTemplates{
		Succeeded: e.WalletDepositSucceededTemplateID,
		Failed:    e.WalletDepositFailedTemplateID,
		Cancelled: e.WalletDepositCancelledTemplateID,
	}); err != nil {
		return nil, err
	}
	return svc, nil
}

func ProvideWalletHandler(svc *walletsvc.Service) *handler.WalletHandler {
	return handler.NewWalletHandler(svc)
}
