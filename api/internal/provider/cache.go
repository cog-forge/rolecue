package provider

import "github.com/cog-forge/rolecue/api/internal/pkg/cache"

// ProvideCache constructs the process-wide bounded TTL+LRU cache and returns a cleanup
// hook that stops its background expiration janitor on shutdown.
func ProvideCache() (*cache.MemoryStore, func()) {
	store := cache.NewMemoryStore(cache.DefaultCapacity)
	return store, func() { store.Stop() }
}
