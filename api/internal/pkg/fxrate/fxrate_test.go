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

func TestVNDPerUSD(t *testing.T) {
	tests := []struct {
		name, body string
		status     int
		fallback   float64
		fallErr    error
		want       float64
	}{
		{name: "live rate", body: `{"rates":{"VND":26000}}`, status: 200, fallback: 25000, want: 26000},
		{name: "feed down uses the stored rate", status: 500, fallback: 25000, want: 25000},
		{name: "implausible feed uses the stored rate", body: `{"rates":{"VND":2}}`, status: 200, fallback: 25000, want: 25000},
		{name: "nothing to use", status: 500, fallErr: errors.New("no rows")},
		{name: "implausible stored rate", status: 500, fallback: 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tt.status)
				_, _ = w.Write([]byte(tt.body))
			}))
			defer srv.Close()
			got, err := New(srv.URL, stored(tt.fallback, tt.fallErr)).VNDPerUSD(context.Background())
			if got != tt.want || (err == nil) != (tt.want != 0) {
				t.Fatalf("got %v, %v; want %v", got, err, tt.want)
			}
		})
	}
}

func TestLiveRateIsCachedForAnHour(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		_, _ = w.Write([]byte(`{"rates":{"VND":26000}}`))
	}))
	defer srv.Close()
	s := New(srv.URL, stored(0, errors.New("unused")))
	now := time.Now()
	s.now = func() time.Time { return now }
	for _, step := range []time.Duration{0, time.Minute, time.Hour} {
		now = now.Add(step)
		if _, err := s.VNDPerUSD(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 2 {
		t.Fatalf("calls = %d, want 2", calls)
	}
}
