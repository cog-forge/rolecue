// Package fxrate answers one question: how many VND is one US dollar right now.
package fxrate

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	cacheFor = 10 * time.Minute
	// Anything outside this range is a broken feed, not a market move.
	minRate = 10_000
	maxRate = 100_000
)

// Feed is one public source of the rate.
type Feed struct {
	Name  string
	URL   string
	parse func([]byte) (float64, error)
}

// DefaultFeeds are in order of preference: a Vietnamese bank, then three market data services. None
// needs a key.
func DefaultFeeds() []Feed {
	return []Feed{
		{Name: "vietcombank", URL: "https://portal.vietcombank.com.vn/Usercontrols/TVPortal.TyGia/pXML.aspx?b=10", parse: parseVietcombank},
		{Name: "coinbase", URL: "https://api.coinbase.com/v2/exchange-rates?currency=USD", parse: parseCoinbase},
		{Name: "exchangerate-api", URL: "https://open.er-api.com/v6/latest/USD", parse: parseExchangeRateAPI},
		{Name: "currency-api", URL: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json", parse: parseCurrencyAPI},
	}
}

// FeedsNamed picks default feeds from a comma separated setting, keeping its order; "none" picks none.
func FeedsNamed(setting string) []Feed {
	var out []Feed
	for name := range strings.SplitSeq(setting, ",") {
		for _, feed := range DefaultFeeds() {
			if feed.Name == strings.TrimSpace(name) {
				out = append(out, feed)
			}
		}
	}
	return out
}

// Source asks the public feeds in order and falls back to the rate an administrator recorded.
type Source struct {
	feeds  []Feed
	client *http.Client
	stored func(context.Context) (float64, error)
	now    func() time.Time

	mu      sync.Mutex
	rate    float64
	fetched time.Time
}

// New builds a Source. With no feeds it always uses the stored rate.
func New(feeds []Feed, stored func(context.Context) (float64, error)) *Source {
	return &Source{feeds: feeds, client: &http.Client{Timeout: 3 * time.Second}, stored: stored, now: time.Now}
}

// VNDPerUSD returns the live rate (cached for ten minutes), else the newest stored one.
func (s *Source) VNDPerUSD(ctx context.Context) (float64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.rate > 0 && s.now().Sub(s.fetched) < cacheFor {
		return s.rate, nil
	}
	live, liveErr := s.first(ctx)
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

// first returns the rate of the most preferred feed that answers with a believable one.
func (s *Source) first(ctx context.Context) (float64, error) {
	errs := []error{errors.New("no exchange rate feed answered")}
	for _, feed := range s.feeds {
		rate, err := s.fetch(ctx, feed)
		if err == nil {
			return rate, nil
		}
		errs = append(errs, fmt.Errorf("%s: %w", feed.Name, err))
	}
	return 0, errors.Join(errs...)
}

func (s *Source) fetch(ctx context.Context, feed Feed) (float64, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, feed.URL, nil)
	if err != nil {
		return 0, err
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("answered %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return 0, err
	}
	rate, err := feed.parse(body)
	if err != nil {
		return 0, err
	}
	if !plausible(rate) {
		return 0, fmt.Errorf("gave %v VND per USD", rate)
	}
	return rate, nil
}

// parseVietcombank takes the midpoint of the bank's buying and selling rates, comparable to the market feeds.
func parseVietcombank(body []byte) (float64, error) {
	var list struct {
		Rates []struct {
			Code string `xml:"CurrencyCode,attr"`
			Buy  string `xml:"Buy,attr"`
			Sell string `xml:"Sell,attr"`
		} `xml:"Exrate"`
	}
	if err := xml.Unmarshal(body, &list); err != nil {
		return 0, err
	}
	for _, r := range list.Rates {
		if r.Code != "USD" {
			continue
		}
		buy, err := strconv.ParseFloat(strings.ReplaceAll(r.Buy, ",", ""), 64)
		if err != nil {
			return 0, err
		}
		sell, err := strconv.ParseFloat(strings.ReplaceAll(r.Sell, ",", ""), 64)
		if err != nil {
			return 0, err
		}
		return (buy + sell) / 2, nil
	}
	return 0, errors.New("no USD row")
}

func parseCoinbase(body []byte) (float64, error) {
	var out struct {
		Data struct {
			Rates map[string]string `json:"rates"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return 0, err
	}
	return strconv.ParseFloat(out.Data.Rates["VND"], 64)
}

func parseExchangeRateAPI(body []byte) (float64, error) {
	var out struct {
		Rates map[string]float64 `json:"rates"`
	}
	err := json.Unmarshal(body, &out)
	return out.Rates["VND"], err
}

func parseCurrencyAPI(body []byte) (float64, error) {
	var out struct {
		USD map[string]float64 `json:"usd"`
	}
	err := json.Unmarshal(body, &out)
	return out.USD["vnd"], err
}
