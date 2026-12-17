package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideStorage(cfg *config.Config) (storage.Store, error) {
	return storage.New(cfg.Storage)
}

// ProvideUploadFlow is the one presigned upload flow every feature shares (docs/uploads.md).
func ProvideUploadFlow(pool *pgxpool.Pool, store storage.Store) *uploadgrant.Flow {
	return uploadgrant.NewFlow(pool, store)
}
