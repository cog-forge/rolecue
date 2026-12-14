package voicebench

import (
	"math"
	"testing"
)

func TestUsageUSD(t *testing.T) {
	std := VoiceLiveTiers["std"]
	// 1 h fast = 0.36, 1 h realtime = 1.00, 1M chars = 15
	u := Usage{FastSeconds: 3600, StreamSeconds: 3600, TTSChars: 1_000_000}
	if got := u.USD(std); math.Abs(got-16.36) > 1e-9 {
		t.Fatalf("got %v", got)
	}
	vl := Usage{VLAudioInTok: 1000, VLAudioOutTok: 1000}.USD(std)
	want := 0.015 + 0.011 + 0.026 + 0.022
	if math.Abs(vl-want) > 1e-9 {
		t.Fatalf("voice live %v want %v", vl, want)
	}
}

func TestSessionCostsByHand(t *testing.T) {
	std := VoiceLiveTiers["std"]
	c := SessionCosts(std, 0, 0)
	// A: 450 s fast = 0.045, TTS 1750 chars = 0.02625
	if math.Abs(c["A"]-(450.0/3600*0.36+1750.0/1e6*15)) > 1e-9 {
		t.Fatalf("A = %v", c["A"])
	}
	if math.Abs(c["A1"]-(450.0/3600*1.0+1750.0/1e6*15)) > 1e-9 {
		t.Fatalf("A1 = %v", c["A1"])
	}
	if c["hybrid"] != c["A1"] || c["B-full"] != 0 {
		t.Fatal("with no measured tokens the voice live parts are zero")
	}
	if c2 := SessionCosts(std, 10, 20); c2["hybrid"] <= c2["A1"] || c2["B-full"] <= 0 {
		t.Fatalf("%v", c2)
	}
	if _, err := CallUSD("nope", 1, 1); err == nil {
		t.Fatal("unknown kind")
	}
}
