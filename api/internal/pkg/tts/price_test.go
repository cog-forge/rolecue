package tts_test

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

func TestPriceModel(t *testing.T) {
	for voice, want := range map[string]string{"en-US-AvaNeural": "neural", "en-US-Ava:DragonHDLatestNeural": "neural-hd"} {
		if got := tts.PriceModel(voice); got != want {
			t.Errorf("%s: %s", voice, got)
		}
	}
}
