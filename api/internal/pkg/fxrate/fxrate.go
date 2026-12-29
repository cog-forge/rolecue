// Package fxrate answers one question: how many VND is one US dollar right now.
package fxrate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"
)

const (
	cacheFor = time.Hour
	// Anything outside this range is a broken feed, not a market move.
	minRate = 10_000
	maxRate = 100_000
)

// Source reads the current rate from a public feed and falls back to the rate an administrator recorded.
type Source struct {
	url    string
	client *http.Client
	stored func(context.Context) (float64, error)
	now    func() time.Time

	mu      sync.Mutex
	rate    float64
	fetched time.Time
}

// New builds a Source. An empty url skips the feed and always uses the stored rate.
func New(url string, stored func(context.Context) (float64, error)) *Source {
	return &Source{url: url, client: &http.Client{Timeout: 5 * time.Second}, stored: stored, now: time.Now}
}

// VNDPerUSD returns the live rate (cached for an hour), else the newest stored one.
func (s *Source) VNDPerUSD(ctx context.Context) (float64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.rate > 0 && s.now().Sub(s.fetched) < cacheFor {
		return s.rate, nil
	}
	live, liveErr := s.fetch(ctx)
	if liveErr == nil {
		s.rate, s.fetched = live, s.now()
		return live, nil
	}
	rate, err := s.stored(ctx)
	if err == nil && !plausible(rate) {
		err = fmt.Errorf("stored rate %v is out of range", rate)
	}
	if err != nil {
		return 0, fmt.Errorf("no exchange rate: %w", errors.Join(liveErr, err))
	}
	return rate, nil
}

func plausible(rate float64) bool { return rate >= minRate && rate <= maxRate }

func (s *Source) fetch(ctx context.Context) (float64, error) {
	if s.url == "" {
		return 0, errors.New("no exchange rate feed configured")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.url, nil)
	if err != nil {
		return 0, err
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("exchange rate feed answered %d", resp.StatusCode)
	}
	var body struct {
		Rates map[string]float64 `json:"rates"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body); err != nil {
		return 0, err
	}
	rate := body.Rates["VND"]
	if !plausible(rate) {
		return 0, fmt.Errorf("exchange rate feed gave %v VND per USD", rate)
	}
	return rate, nil
}
