package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/repository"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideMarketplaceRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

// ProvideMarketplaceService emails sellers about decisions on their listings and both sides of a purchase,
// through the shared dispatcher. A template left blank disables that one notice.
func ProvideMarketplaceService(repo *repository.Repository, store storage.Store, settings bizsettings.Source, dispatcher *email.Dispatcher, cfg *config.Config) (*service.Service, error) {
	svc := service.New(repo, store)
	svc.SetSettingsSource(settings)
	// The preview reads what an upload may store, so its cap is the upload's.
	svc.SetModelPreviewSource(store, cfg.AvatarConversion.MaxOutputBytes)
	svc.SetPreviewWriter(store)
	e := cfg.Email
	if err := svc.SetNotices(dispatcher, cfg.Auth.PublicURL, service.NoticeTemplates{
		Approved:        e.MarketplaceListingApprovedTemplateID,
		Rejected:        e.MarketplaceListingRejectedTemplateID,
		Suspended:       e.MarketplaceListingSuspendedTemplateID,
		Delisted:        e.MarketplaceListingDelistedTemplateID,
		PurchaseReceipt: e.MarketplacePurchaseReceiptTemplateID,
		PurchaseSold:    e.MarketplacePurchaseSoldTemplateID,
	}); err != nil {
		return nil, err
	}
	return svc, nil
}

func ProvideMarketplaceHandler(svc *service.Service) *handler.MarketplaceHandler {
	return handler.NewMarketplaceHandler(svc)
}
