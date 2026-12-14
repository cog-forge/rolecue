package voicebench

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"sort"
	"strings"
	"time"
)

// TierOf maps a Voice Live model to its price tier, from the table on the Voice Live overview page
// (read 2026-12-14). Unknown models are priced as the dearest tier so the estimate is never low.
func TierOf(model string) string {
	switch {
	case in(model, "gpt-4.1-nano", "gpt-5-nano", "gpt-6-luna", "microsoft-realtime-flash-1", "phi4-mm-realtime"):
		return "lite"
	case in(model, "gpt-realtime-2.1-mini", "gpt-realtime-mini", "gpt-4o-mini", "gpt-4.1-mini", "gpt-5.6-luna", "gpt-5-mini"):
		return "std"
	}
	return "pro"
}

func in(s string, set ...string) bool {
	for _, v := range set {
		if s == v {
			return true
		}
	}
	return false
}

// RTT is the median TLS handshake time to host:443 over n tries, in milliseconds (-1 when unreachable).
// It measures the network path only: no credentials are sent.
func RTT(ctx context.Context, host string, n int) int64 {
	var v []int64
	d := &net.Dialer{Timeout: 5 * time.Second}
	for range n {
		t0 := time.Now()
		conn, err := tls.DialWithDialer(d, "tcp", host+":443", &tls.Config{MinVersion: tls.VersionTLS12})
		if err != nil {
			continue
		}
		v = append(v, time.Since(t0).Milliseconds())
		_ = conn.Close()
		if ctx.Err() != nil {
			break
		}
	}
	if len(v) == 0 {
		return -1
	}
	sort.Slice(v, func(i, j int) bool { return v[i] < v[j] })
	return v[len(v)/2]
}

// ProbeVoiceLive opens a session for each candidate model until one accepts the session configuration. It
// sends no audio, so it costs nothing. The chosen model is empty when none works.
func ProbeVoiceLive(ctx context.Context, endpoint, key, voice string, models []string) (chosen string, probes []Probe) {
	for _, model := range models {
		url, err := VoiceLiveURL(endpoint, model)
		if err != nil {
			return "", append(probes, Probe{Name: "voice live endpoint", Detail: err.Error()})
		}
		arm := &VoiceLiveArm{Cfg: VLConfig{URL: url, Key: key, Model: model, Voice: voice, Reply: false, Instructions: "probe", Tier: TierOf(model)}}
		sw := NewStopwatch(RealClock())
		c, setup, derr := arm.dial(ctx, sw)
		if derr != nil {
			probes = append(probes, Probe{Name: "voice live handshake " + model, Detail: "websocket not opened: " + derr.Error()})
			if derr.Error() == "auth" || derr.Error() == "quota" {
				return "", probes
			}
			continue
		}
		hctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		raw, herr := arm.handshakeRaw(hctx, c)
		cancel()
		c.close()
		if herr != nil {
			probes = append(probes, Probe{Name: "voice live handshake " + model, Detail: "session.update refused: " + herr.Error()})
			continue
		}
		body := string(raw)
		viseme := strings.Contains(body, "viseme_id")
		probes = append(probes, Probe{Name: "voice live handshake " + model, OK: true,
			Detail: fmt.Sprintf("session accepted in %d ms; voice %s; viseme output echoed: %v; tier %s", setup, voice, viseme, TierOf(model))})
		return model, probes
	}
	return "", probes
}
