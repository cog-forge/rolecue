package fxrate

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func stored(rate float64, err error) func(context.Context) (float64, error) {
	return func(context.Context) (float64, error) { return rate, err }
}

// feeds serves one body per feed; an empty body answers 500.
func feeds(t *testing.T, bodies ...string) []Feed {
	t.Helper()
	var out []Feed
	for _, body := range bodies {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			if body == "" {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			_, _ = w.Write([]byte(body))
		}))
		t.Cleanup(srv.Close)
		out = append(out, Feed{Name: "test", URL: srv.URL, parse: parseExchangeRateAPI})
	}
	return out
}

func rate(v string) string { return `{"rates":{"VND":` + v + `}}` }

func TestVNDPerUSD(t *testing.T) {
	tests := []struct {
		name     string
		bodies   []string
		fallback float64
		fallErr  error
		want     float64
	}{
		{name: "the preferred feed wins", bodies: []string{rate("26000"), rate("25900")}, want: 26000},
		{name: "a failing or implausible feed hands over to the next", bodies: []string{"", rate("2"), rate("25900")}, want: 25900},
		{name: "all down uses the stored rate", bodies: []string{"", ""}, fallback: 25000, want: 25000},
		{name: "no feeds uses the stored rate", fallback: 25000, want: 25000},
		{name: "nothing to use", bodies: []string{""}, fallErr: errors.New("no rows")},
		{name: "implausible stored rate", bodies: []string{""}, fallback: 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := New(feeds(t, tt.bodies...), stored(tt.fallback, tt.fallErr)).VNDPerUSD(context.Background())
			if got != tt.want || (err == nil) != (tt.want != 0) {
				t.Fatalf("got %v, %v; want %v", got, err, tt.want)
			}
		})
	}
}

func TestLiveRateIsCachedForTenMinutes(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		_, _ = w.Write([]byte(rate("26000")))
	}))
	defer srv.Close()
	s := New([]Feed{{Name: "test", URL: srv.URL, parse: parseExchangeRateAPI}}, stored(0, errors.New("unused")))
	now := time.Now()
	s.now = func() time.Time { return now }
	for _, step := range []time.Duration{0, 9 * time.Minute, 2 * time.Minute} {
		now = now.Add(step)
		if _, err := s.VNDPerUSD(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 2 {
		t.Fatalf("calls = %d, want 2", calls)
	}
}

func TestParsers(t *testing.T) {
	tests := []struct {
		name, body string
		parse      func([]byte) (float64, error)
		want       float64
	}{
		{"vietcombank", `<ExrateList><DateTime>x</DateTime><Exrate CurrencyCode="USD" Buy="25,740.00" Transfer="25,770.00" Sell="26,150.00"/></ExrateList>`, parseVietcombank, 25945},
		{"coinbase", `{"data":{"rates":{"VND":"25958.5"}}}`, parseCoinbase, 25958.5},
		{"exchangerate-api", rate("25973.5"), parseExchangeRateAPI, 25973.5},
		{"currency-api", `{"usd":{"vnd":25969.6}}`, parseCurrencyAPI, 25969.6},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := tt.parse([]byte(tt.body))
			if err != nil || got != tt.want {
				t.Fatalf("got %v, %v; want %v", got, err, tt.want)
			}
		})
	}
}

func TestFeedsNamed(t *testing.T) {
	got := FeedsNamed(" coinbase, vietcombank ")
	if len(got) != 2 || got[0].Name != "coinbase" || got[1].Name != "vietcombank" {
		t.Fatalf("got %v, want coinbase then vietcombank", got)
	}
	if got := FeedsNamed("none"); len(got) != 0 {
		t.Fatalf("got %d feeds, want 0", len(got))
	}
}
