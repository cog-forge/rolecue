package fxrate

import (
	"context"
	"os"
	"testing"
)

// Run by hand to see that every real feed still parses: FXRATE_LIVE=1 go test -run Live -v ./internal/pkg/fxrate
func TestLiveFeeds(t *testing.T) {
	if os.Getenv("FXRATE_LIVE") == "" {
		t.Skip("set FXRATE_LIVE=1 to call the real feeds")
	}
	s := New(DefaultFeeds(), nil)
	for _, feed := range s.feeds {
		got, err := s.fetch(context.Background(), feed)
		if err != nil {
			t.Errorf("%s: %v", feed.Name, err)
		}
		t.Logf("%s: %.2f", feed.Name, got)
	}
}
