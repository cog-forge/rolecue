package cache

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"runtime/debug"
	"sync/atomic"
	"time"

	"github.com/jellydator/ttlcache/v3"
	"golang.org/x/sync/singleflight"
)

const (
	// DefaultCapacity caps the in-memory LRU cache to bound RAM usage.
	DefaultCapacity = 8192

	// epochStripes is a power-of-two fixed table (~128 KB) of monotonic epoch counters.
	// Using a fixed striped table eliminates unbounded map growth and ABA resets on eviction.
	epochStripes = 16384

	// defaultLoaderTimeout bounds detached singleflight loaders so an orphaned DB query cannot hang forever.
	defaultLoaderTimeout = 15 * time.Second
)

// Stats holds atomic cache counters for observability and testing.
type Stats struct {
	Hits              uint64
	Misses            uint64
	SingleflightWaits uint64
	Bumps             uint64
	Errors            uint64
}

// Store is the narrow caching contract injected into domain services.
// All invalidation flows through O(1) namespace-epoch bumps so singleflight
// loaders writing pre-bump keys can never poison post-bump readers.
type Store interface {
	getRaw(ctx context.Context, key string, ttl time.Duration, loader func(context.Context) (any, error)) (any, error)
	Epoch(namespace string) uint64
	Bump(namespaces ...string)
	Stats() Stats
	Stop()
}

// MemoryStore is an in-process bounded TTL+LRU cache backed by ttlcache/v3 and singleflight.
type MemoryStore struct {
	cache   *ttlcache.Cache[string, any]
	sf      singleflight.Group
	epochs  [epochStripes]atomic.Uint64
	timeout time.Duration

	hits     atomic.Uint64
	misses   atomic.Uint64
	sfWaits  atomic.Uint64
	bumps    atomic.Uint64
	loadErrs atomic.Uint64
}

// NewMemoryStore creates and starts a bounded in-memory TTL cache with absolute (non-sliding) expiration.
func NewMemoryStore(capacity uint64) *MemoryStore {
	if capacity == 0 {
		capacity = DefaultCapacity
	}
	c := ttlcache.New[string, any](
		ttlcache.WithCapacity[string, any](capacity),
		ttlcache.WithDisableTouchOnHit[string, any](),
	)
	m := &MemoryStore{
		cache:   c,
		timeout: defaultLoaderTimeout,
	}
	for i := range m.epochs {
		m.epochs[i].Store(1)
	}
	go c.Start()
	return m
}

// Stop terminates the background expiration janitor.
func (m *MemoryStore) Stop() {
	if m == nil || m.cache == nil {
		return
	}
	m.cache.Stop()
}

// Epoch returns the current monotonic generation counter for a namespace (always >= 1).
func (m *MemoryStore) Epoch(namespace string) uint64 {
	if m == nil {
		return 1
	}
	return m.epochs[stripeIndex(namespace)].Load()
}

// Bump increments the generation counter for each provided namespace in O(1).
func (m *MemoryStore) Bump(namespaces ...string) {
	if m == nil {
		return
	}
	for _, ns := range namespaces {
		if ns == "" {
			continue
		}
		m.epochs[stripeIndex(ns)].Add(1)
		m.bumps.Add(1)
	}
}

// Stats returns a point-in-time snapshot of atomic cache metrics.
func (m *MemoryStore) Stats() Stats {
	if m == nil {
		return Stats{}
	}
	return Stats{
		Hits:              m.hits.Load(),
		Misses:            m.misses.Load(),
		SingleflightWaits: m.sfWaits.Load(),
		Bumps:             m.bumps.Load(),
		Errors:            m.loadErrs.Load(),
	}
}

func (m *MemoryStore) getRaw(
	ctx context.Context,
	key string,
	ttl time.Duration,
	loader func(context.Context) (any, error),
) (any, error) {
	if item := m.cache.Get(key); item != nil {
		m.hits.Add(1)
		return item.Value(), nil
	}
	m.misses.Add(1)

	var ran atomic.Bool
	ch := m.sf.DoChan(key, func() (res any, err error) {
		ran.Store(true)
		defer func() {
			if r := recover(); r != nil {
				err = fmt.Errorf("cache loader panic for key %q: %v\n%s", key, r, debug.Stack())
				res = nil
			}
		}()

		// Re-check cache in case a previous flight just populated it.
		if item := m.cache.Get(key); item != nil {
			return item.Value(), nil
		}

		// Detach caller cancellation so cancelling Request A does not fail Request B waiting on the same key.
		loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), m.timeout)
		defer cancel()

		val, loadErr := loader(loadCtx)
		if loadErr != nil {
			m.loadErrs.Add(1)
			return nil, loadErr
		}
		m.cache.Set(key, val, ttl)
		return val, nil
	})

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case r := <-ch:
		if r.Shared && !ran.Load() {
			m.sfWaits.Add(1)
		}
		if r.Err != nil {
			return nil, r.Err
		}
		return r.Val, nil
	}
}

// GetOrLoad returns a typed cached value or executes loader via singleflight.
// When store is nil (e.g. in isolated unit tests), it invokes loader directly.
func GetOrLoad[T any](
	ctx context.Context,
	store Store,
	key string,
	ttl time.Duration,
	loader func(context.Context) (T, error),
) (T, error) {
	if store == nil {
		return loader(ctx)
	}
	raw, err := store.getRaw(ctx, key, ttl, func(loadCtx context.Context) (any, error) {
		return loader(loadCtx)
	})
	if err != nil {
		var zero T
		return zero, err
	}
	val, ok := raw.(T)
	if !ok {
		var zero T
		return zero, fmt.Errorf("cache type mismatch for key %q", key)
	}
	return val, nil
}

// HashKey produces a deterministic 16-hex-char digest of any JSON-serializable filter/request struct.
func HashKey(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		sum := sha256.Sum256([]byte(fmt.Sprintf("%#v", v)))
		return hex.EncodeToString(sum[:8])
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:8])
}

func stripeIndex(ns string) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(ns))
	return h.Sum64() & (epochStripes - 1)
}
