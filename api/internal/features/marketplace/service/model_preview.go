package service

import (
	"context"
	"io"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/modelpreview"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type ModelPreviewSource interface {
	Download(context.Context, string) (storage.Object, error)
}

type previewEntry struct {
	vrm     []byte
	expires time.Time
}

type previewModels struct {
	source ModelPreviewSource
	// maxSource is the largest stored model a preview is built from.
	maxSource int64
	slots     chan struct{}
	mu        sync.Mutex
	cache     map[string]previewEntry
}

// SetModelPreviewSource configures preview generation before the service starts serving requests.
// maxSourceBytes is the largest stored model it will read: pass the upload cap so every uploaded avatar can be
// listed. Zero or less keeps modelpreview.DefaultMaxSourceBytes.
func (s *Service) SetModelPreviewSource(source ModelPreviewSource, maxSourceBytes int64) {
	if maxSourceBytes <= 0 {
		maxSourceBytes = modelpreview.DefaultMaxSourceBytes
	}
	s.models = &previewModels{
		source:    source,
		maxSource: maxSourceBytes,
		slots:     make(chan struct{}, 2),
		cache:     make(map[string]previewEntry),
	}
}

func previewUnavailable() error {
	return apperror.New(apperror.CodeAvatarAssetUnavailable, "3D preview is temporarily unavailable")
}

func (s *Service) CatalogModelPreview(ctx context.Context, caller, id uuid.UUID) ([]byte, error) {
	// Visibility is checked on every request, including cache hits.
	item, err := s.CatalogItem(ctx, caller, id)
	if err != nil {
		return nil, err
	}
	if s.models == nil || s.models.source == nil || item.ModelPath == "" {
		return nil, previewUnavailable()
	}
	return s.models.load(ctx, item.ModelPath)
}

func (models *previewModels) load(ctx context.Context, key string) ([]byte, error) {
	if vrm := models.cached(key); vrm != nil {
		return vrm, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	select {
	case models.slots <- struct{}{}:
		defer func() { <-models.slots }()
	case <-ctx.Done():
		return nil, previewUnavailable()
	}
	if vrm := models.cached(key); vrm != nil {
		return vrm, nil
	}
	obj, err := models.source.Download(ctx, key)
	if err != nil {
		return nil, previewUnavailable()
	}
	if obj.Size > models.maxSource {
		_ = obj.Body.Close()
		return nil, previewUnavailable()
	}
	source, readErr := io.ReadAll(io.LimitReader(obj.Body, models.maxSource+1))
	closeErr := obj.Body.Close()
	if readErr != nil || closeErr != nil || ctx.Err() != nil {
		return nil, previewUnavailable()
	}
	vrm, err := modelpreview.Build(source, models.maxSource)
	if err != nil {
		return nil, previewUnavailable()
	}
	models.remember(key, vrm)
	return vrm, nil
}

func (models *previewModels) cached(key string) []byte {
	models.mu.Lock()
	defer models.mu.Unlock()
	if entry, ok := models.cache[key]; ok && time.Now().Before(entry.expires) {
		return entry.vrm
	}
	return nil
}

func (models *previewModels) remember(key string, vrm []byte) {
	models.mu.Lock()
	defer models.mu.Unlock()
	if _, exists := models.cache[key]; !exists && len(models.cache) >= 4 {
		var oldestKey string
		var oldestTime time.Time
		for key, entry := range models.cache {
			if oldestTime.IsZero() || entry.expires.Before(oldestTime) {
				oldestKey, oldestTime = key, entry.expires
			}
		}
		delete(models.cache, oldestKey)
	}
	models.cache[key] = previewEntry{vrm: vrm, expires: time.Now().Add(PreviewTTL)}
}
