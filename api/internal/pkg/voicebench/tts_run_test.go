package voicebench

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

func TestTermMisses(t *testing.T) {
	m, n := TermMisses([]string{"idempotent", "exponential backoff", "PostgreSQL"}, "An Idempotent handler with exponential back off in postgres sql")
	if n != 3 || m != 2 {
		t.Fatalf("missed %d of %d", m, n)
	}
	if m, _ := TermMisses([]string{"Kubernetes"}, "we run it on kubernetes."); m != 0 {
		t.Fatal("case and punctuation must not matter")
	}
	if len(TechScripts) != 3 || len(Questions) != 6 {
		t.Fatal("the benchmark scripts changed size")
	}
	for _, q := range Questions {
		if len(q) < 180 || len(q) > 330 {
			t.Fatalf("question length %d is far from 250: %q", len(q), q)
		}
	}
}

func TestPCMSynthSendsPCMFormatAndParsesWAV(t *testing.T) {
	wav := tone(24000, 300, 4000).WAV()
	var gotFormat, gotKey string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotFormat, gotKey = r.Header.Get("X-Microsoft-OutputFormat"), r.Header.Get("Ocp-Apim-Subscription-Key")
		_, _ = w.Write(wav)
	}))
	defer srv.Close()
	a, err := (&PCMSynth{Key: "k", BaseURL: srv.URL}).Synthesize(context.Background(), "en-IN-NeerjaNeural", "a < b & c")
	if err != nil || a.Rate != 24000 || a.DurationMs() < 295 || gotFormat != "riff-24khz-16bit-mono-pcm" || gotKey != "k" {
		t.Fatalf("%v %+v %q", err, a.Rate, gotFormat)
	}
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(429) }))
	defer bad.Close()
	if _, err := (&PCMSynth{Key: "k", BaseURL: bad.URL}).Synthesize(context.Background(), "v", "x"); err == nil {
		t.Fatal("HTTP 429 must be an error")
	}
}

type fakeSynth struct {
	res tts.Result
	err error
}

func (f fakeSynth) Capabilities() tts.Capabilities { return tts.Capabilities{Visemes: true} }
func (f fakeSynth) Synthesize(context.Context, tts.Request) (tts.Result, error) {
	return f.res, f.err
}

func TestRunTTSChecksVisemesAgainstMP3Length(t *testing.T) {
	audio := make([]byte, 24000) // 1 s of 192 kbps MP3
	res := tts.Result{Audio: audio, Visemes: []tts.Viseme{{OffsetMs: 0, ID: 0}, {OffsetMs: 120, ID: 2}, {OffsetMs: 950, ID: 0}}}
	run := RunTTS(context.Background(), fakeSynth{res: res}, "sdk", 1, "hello", "v", virtualClock())
	if run.Status != StatusOK || run.AudioMs != 1000 || !run.Check.Pass || run.Check.DriftMs != 50 {
		t.Fatalf("%+v", run)
	}
	rest := RunTTS(context.Background(), fakeSynth{res: tts.Result{Audio: audio}}, "rest", 1, "hello", "v", virtualClock())
	if rest.Check.Pass || rest.Check.Count != 0 {
		t.Fatal("a path without visemes fails the mouth check")
	}
	if r := RunTTS(context.Background(), fakeSynth{err: tts.ErrQuota}, "rest", 1, "x", "v", virtualClock()); r.Reason != "quota" {
		t.Fatalf("%+v", r)
	}
}
