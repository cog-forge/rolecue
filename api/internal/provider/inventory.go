package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/converter"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/repository"
	"github.com/cog-forge/rolecue/api/internal/features/inventory/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideInventoryRepository(pool *pgxpool.Pool, settings bizsettings.Source) *repository.Repository {
	repo := repository.NewRepository(pool)
	repo.SetPriceSource(settings)
	return repo
}

func ProvideAvatarConverter(cfg *config.Config) *converter.Blender {
	c := cfg.AvatarConversion
	return &converter.Blender{Binary: c.BlenderBinary, Timeout: c.Timeout, MaxOutput: c.MaxOutputBytes, CommercialUsage: c.CommercialUsage, LicenseURL: c.LicenseURL}
}

func ProvideAvatarConversionService(repo *repository.Repository, store storage.Store, runner *converter.Blender, cfg *config.Config) *service.AvatarConversionService {
	return service.NewAvatarConversionService(repo, store, runner, cfg.AvatarConversion)
}

func ProvideAvatarVRMService(repo *repository.Repository, store storage.Store, uploads *uploadgrant.Flow, cfg *config.Config) *service.AvatarVRMService {
	return service.NewAvatarVRMService(repo, store, uploads, cfg.AvatarConversion)
}

func ProvideAvatarCreateHandler(svc *service.AvatarConversionService, vrm *service.AvatarVRMService, cfg *config.Config) *handler.AvatarCreateHandler {
	return handler.NewAvatarCreateHandler(svc, cfg.AvatarConversion.MaxInputBytes, cfg.AvatarConversion.Timeout).WithVRM(vrm)
}
func ProvideInventoryService(repo *repository.Repository, store storage.Store) *service.Service {
	return service.NewService(repo, store)
}
func ProvideInventoryHandler(svc *service.Service) *handler.InventoryHandler {
	return handler.NewInventoryHandler(svc)
}
