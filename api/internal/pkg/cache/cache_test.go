package cache

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestMemoryStore_HitMissAndAbsoluteTTL(t *testing.T) {
	store := NewMemoryStore(128)
	defer store.Stop()

	var calls atomic.Int32
	loader := func(context.Context) (string, error) {
		n := calls.Add(1)
		return fmt.Sprintf("v-%d", n), nil
	}

	v1, err := GetOrLoad(context.Background(), store, "k1", 80*time.Millisecond, loader)
	require.NoError(t, err)
	require.Equal(t, "v-1", v1)

	// Repeated hits within TTL must NOT extend TTL (WithDisableTouchOnHit).
	for range 3 {
		time.Sleep(15 * time.Millisecond)
		v, err := GetOrLoad(context.Background(), store, "k1", 80*time.Millisecond, loader)
		require.NoError(t, err)
		require.Equal(t, "v-1", v)
	}
	require.Equal(t, int32(1), calls.Load())

	// Wait past absolute 80ms TTL.
	time.Sleep(60 * time.Millisecond)
	v2, err := GetOrLoad(context.Background(), store, "k1", 80*time.Millisecond, loader)
	require.NoError(t, err)
	require.Equal(t, "v-2", v2)
	require.Equal(t, int32(2), calls.Load())
}

func TestMemoryStore_SingleflightCoalescesConcurrentMisses(t *testing.T) {
	store := NewMemoryStore(128)
	defer store.Stop()

	var calls atomic.Int32
	gate := make(chan struct{})
	loader := func(context.Context) (int, error) {
		calls.Add(1)
		<-gate
		return 42, nil
	}

	const workers = 40
	var wg sync.WaitGroup
	wg.Add(workers)
	results := make([]int, workers)
	errs := make([]error, workers)
	for i := range workers {
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = GetOrLoad(context.Background(), store, "hot-key", time.Minute, loader)
		}(i)
	}

	time.Sleep(25 * time.Millisecond)
	close(gate)
	wg.Wait()

	require.Equal(t, int32(1), calls.Load())
	for i := range workers {
		require.NoError(t, errs[i])
		require.Equal(t, 42, results[i])
	}
}

func TestMemoryStore_CallerCancelDoesNotPoisonWaiter(t *testing.T) {
	store := NewMemoryStore(128)
	defer store.Stop()

	started := make(chan struct{})
	release := make(chan struct{})
	loader := func(ctx context.Context) (string, error) {
		close(started)
		select {
		case <-release:
			return "ok", nil
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}

	ctxA, cancelA := context.WithCancel(context.Background())
	errA := make(chan error, 1)
	go func() {
		_, err := GetOrLoad(ctxA, store, "shared", time.Minute, loader)
		errA <- err
	}()

	<-started
	resB := make(chan string, 1)
	errB := make(chan error, 1)
	go func() {
		v, err := GetOrLoad(context.Background(), store, "shared", time.Minute, loader)
		resB <- v
		errB <- err
	}()

	// Cancel Request A while Request B is waiting on the same singleflight.
	cancelA()
	require.ErrorIs(t, <-errA, context.Canceled)

	close(release)
	require.NoError(t, <-errB)
	require.Equal(t, "ok", <-resB)
}

func TestMemoryStore_PanicRecoveredAsError(t *testing.T) {
	store := NewMemoryStore(128)
	defer store.Stop()

	_, err := GetOrLoad(context.Background(), store, "boom", time.Minute, func(context.Context) (string, error) {
		panic("unexpected nil deref")
	})
	require.Error(t, err)
	require.Contains(t, err.Error(), "cache loader panic")
}

func TestMemoryStore_ErrorsNotCached(t *testing.T) {
	store := NewMemoryStore(128)
	defer store.Stop()

	sentinel := errors.New("db hiccup")
	var calls atomic.Int32
	_, err := GetOrLoad(context.Background(), store, "err-key", time.Minute, func(context.Context) (string, error) {
		calls.Add(1)
		return "", sentinel
	})
	require.ErrorIs(t, err, sentinel)

	v, err := GetOrLoad(context.Background(), store, "err-key", time.Minute, func(context.Context) (string, error) {
		calls.Add(1)
		return "recovered", nil
	})
	require.NoError(t, err)
	require.Equal(t, "recovered", v)
	require.Equal(t, int32(2), calls.Load())
}

func TestMemoryStore_NamespaceEpochInvalidation(t *testing.T) {
	store := NewMemoryStore(128)
	defer store.Stop()

	ns := NSJobBoard()
	var calls atomic.Int32
	load := func() (string, error) {
		key := fmt.Sprintf("jb:list:e%d:all", store.Epoch(ns))
		return GetOrLoad(context.Background(), store, key, time.Minute, func(context.Context) (string, error) {
			return fmt.Sprintf("gen-%d", calls.Add(1)), nil
		})
	}

	v1, err := load()
	require.NoError(t, err)
	require.Equal(t, "gen-1", v1)

	v1Hit, err := load()
	require.NoError(t, err)
	require.Equal(t, "gen-1", v1Hit)
	require.Equal(t, int32(1), calls.Load())

	store.Bump(ns)
	v2, err := load()
	require.NoError(t, err)
	require.Equal(t, "gen-2", v2)
	require.Equal(t, int32(2), calls.Load())
}

func TestGetOrLoad_NilStoreFallsThrough(t *testing.T) {
	v, err := GetOrLoad(context.Background(), nil, "k", time.Minute, func(context.Context) (int, error) {
		return 7, nil
	})
	require.NoError(t, err)
	require.Equal(t, 7, v)
}
