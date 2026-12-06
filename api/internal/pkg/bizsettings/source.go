package bizsettings

import (
	"context"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
)

// Source hands out the business settings in force right now. Consumers call Current on every operation
// instead of keeping a copy, so a saved change reaches them without a restart.
type Source interface {
	Current(ctx context.Context) Values
}

// Static is a Source with a fixed value: the legacy behaviour of a service nobody wired a live source into,
// and the source of tests.
type Static Values

// Current returns the fixed values.
func (s Static) Current(context.Context) Values { return Values(s) }

// Loader reads the saved settings. found is false when nothing was ever saved.
type Loader func(ctx context.Context) (values Values, found bool, err error)

// CacheTTL is how long an API instance keeps the settings it read. A save on another instance reaches this one
// within the TTL; a save on this instance is applied at once through Set.
const CacheTTL = 10 * time.Second

// loadTimeout bounds one read so a slow database cannot stall the requests that wait for the settings.
const loadTimeout = 2 * time.Second

// Cached is the live Source: the saved settings, or the defaults while nothing is saved, read through a
// short cache. A failed read serves the last good value (the defaults at first) and logs, so a database blip
// can never stop an interview from starting or a purchase from pricing.
type Cached struct {
	loader   Loader
	defaults Values
	ttl      time.Duration
	now      func() time.Time

	mu      sync.Mutex
	value   Values
	expires time.Time
	loaded  bool
	warned  time.Time
}

// NewCached builds the source. A zero ttl uses CacheTTL.
func NewCached(loader Loader, defaults Values, ttl time.Duration) *Cached {
	if ttl <= 0 {
		ttl = CacheTTL
	}
	return &Cached{loader: loader, defaults: defaults, ttl: ttl, now: time.Now, value: defaults}
}

// Current returns the cached values, refreshing them when the TTL has passed.
func (c *Cached) Current(ctx context.Context) Values {
	c.mu.Lock()
	if c.loaded && c.now().Before(c.expires) {
		v := c.value
		c.mu.Unlock()
		return v
	}
	c.mu.Unlock()

	loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), loadTimeout)
	defer cancel()
	values, found, err := c.loader(loadCtx)

	c.mu.Lock()
	defer c.mu.Unlock()
	if err != nil {
		// Keep serving what we have and retry soon, not on every request.
		c.expires = c.now().Add(time.Second)
		c.loaded = true
		if c.now().Sub(c.warned) > time.Minute {
			c.warned = c.now()
			logger.FromContext(ctx).Warn("business settings could not be read; serving the last known values", logger.Cause(err))
		}
		return c.value
	}
	if !found {
		values = c.defaults
	}
	c.value, c.expires, c.loaded = values, c.now().Add(c.ttl), true
	return c.value
}

// Set replaces the cached values at once, after a save on this instance.
func (c *Cached) Set(values Values) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.value, c.expires, c.loaded = values, c.now().Add(c.ttl), true
}

// Defaults returns the values in force while nothing is saved.
func (c *Cached) Defaults() Values { return c.defaults }

// CoreQuestions is the core question limit in force: the live setting when a source is wired and reports one,
// otherwise fallback (the startup value a service was built with).
func CoreQuestions(ctx context.Context, source Source, fallback int) int {
	if source != nil {
		if n := source.Current(ctx).CoreQuestions; n > 0 {
			return int(n)
		}
	}
	return fallback
}
