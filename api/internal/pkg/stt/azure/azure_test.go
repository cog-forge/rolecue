package azure

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"go.uber.org/zap"
	"go.uber.org/zap/zaptest/observer"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
)

func TestTranscribe(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   error
		reason string
	}{
		{"success", 200, `{"durationMilliseconds":180001,"combinedPhrases":[{"text":"A synthetic answer."}],"phrases":[{"text":"A synthetic answer.","durationMilliseconds":1500,"confidence":0.7}]}`, nil, ""},
		{"malformed confidence", 200, `{"durationMilliseconds":180001,"combinedPhrases":[{"text":"A synthetic answer."}],"phrases":"invalid"}`, nil, ""},
		{"silence", 200, `{"durationMilliseconds":10000,"combinedPhrases":[]}`, stt.ErrNoSpeech, "no_speech"},
		{"whitespace", 200, `{"durationMilliseconds":10,"combinedPhrases":[{"text":"  "}]}`, stt.ErrNoSpeech, "no_speech"},
		{"unsupported", 400, `private provider body`, stt.ErrUnsupportedAudio, "unsupported_audio"},
		{"media", 415, `private provider body`, stt.ErrUnsupportedAudio, "unsupported_audio"},
		{"auth", 401, `private provider body`, stt.ErrUnavailable, "auth_rejected"},
		{"forbidden", 403, `private provider body`, stt.ErrUnavailable, "auth_rejected"},
		{"quota", 429, `private provider body`, stt.ErrUnavailable, "rate_limited"},
		{"server", 503, `private provider body`, stt.ErrUnavailable, "http_5xx"},
		{"malformed", 200, `invalid private response`, stt.ErrUnavailable, "invalid_response"},
		{"missing duration", 200, `{"combinedPhrases":[{"text":"A synthetic answer."}]}`, stt.ErrUnavailable, "invalid_response"},
		{"negative duration", 200, `{"durationMilliseconds":-1}`, stt.ErrUnavailable, "invalid_response"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.Method != "POST" || r.Header.Get("Ocp-Apim-Subscription-Key") != "test-key" {
					t.Error("incorrect request")
				}
				if err := r.ParseMultipartForm(1 << 20); err != nil {
					t.Error(err)
				}
				if r.FormValue("definition") != `{"locales":["en-US"]}` {
					t.Error("incorrect locale")
				}
				f, h, err := r.FormFile("audio")
				if err != nil {
					t.Error(err)
				} else {
					defer func() { _ = f.Close() }()
					if h.Header.Get("Content-Type") != "audio/webm" {
						t.Error("incorrect MIME")
					}
				}
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer server.Close()
			c, err := New(Config{Key: "test-key", Region: "koreacentral", Timeout: time.Second}, WithEndpoint(server.URL), WithRetries(0))
			if err != nil {
				t.Fatal(err)
			}
			result, err := c.Transcribe(context.Background(), stt.Audio{Data: []byte("synthetic audio"), MimeType: "audio/webm"})
			if !errors.Is(err, tc.want) {
				t.Fatalf("unexpected error class: %v", err)
			}
			if tc.reason != "" && FailureReason(err) != tc.reason {
				t.Error("wrong reason")
			}
			if err != nil && strings.Contains(err.Error(), "private") {
				t.Error("provider data leaked")
			}
			if tc.want == nil && (result.Text != "A synthetic answer." || result.Duration != 180001*time.Millisecond) {
				t.Error("incorrect transcript or duration mapping")
			}
			if tc.name == "success" {
				if result.Confidence == nil || *result.Confidence != 0.70 {
					t.Errorf("confidence = %v, want 0.70", result.Confidence)
				}
			} else if result.Confidence != nil {
				t.Error("unexpected confidence")
			}
			if calls.Load() != 1 {
				t.Error("unexpected retry")
			}
		})
	}
}

func TestRetries(t *testing.T) {
	const heard = `{"durationMilliseconds":1500,"combinedPhrases":[{"text":"A synthetic answer."}]}`
	for _, tc := range []struct {
		name     string
		statuses []int
		calls    int
		reason   string
	}{
		{"busy once", []int{429, 200}, 2, ""},
		{"busy twice", []int{429, 503, 200}, 3, ""},
		{"busy every time", []int{429, 429, 429, 200}, 3, "rate_limited"},
		{"rejected key", []int{401, 200}, 1, "auth_rejected"},
		{"unreadable recording", []int{400, 200}, 1, "unsupported_audio"},
		{"busy, then unreadable", []int{429, 415, 200}, 2, "unsupported_audio"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var calls atomic.Int32
			var bodies []string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				n := calls.Add(1)
				f, _, err := r.FormFile("audio")
				if err != nil {
					t.Error(err)
					return
				}
				defer func() { _ = f.Close() }()
				data, _ := io.ReadAll(f)
				bodies = append(bodies, string(data))
				w.WriteHeader(tc.statuses[n-1])
				_, _ = w.Write([]byte(heard))
			}))
			defer server.Close()
			c, err := New(Config{Key: "test", Region: "koreacentral", Timeout: 5 * time.Second}, WithEndpoint(server.URL), WithBackoff(time.Millisecond))
			if err != nil {
				t.Fatal(err)
			}
			result, err := c.Transcribe(context.Background(), stt.Audio{Data: []byte("synthetic audio"), MimeType: "audio/webm"})
			if FailureReason(err) != tc.reason || int(calls.Load()) != tc.calls {
				t.Fatalf("reason = %q after %d calls, want %q after %d", FailureReason(err), calls.Load(), tc.reason, tc.calls)
			}
			if err == nil && result.Text != "A synthetic answer." {
				t.Errorf("text = %q", result.Text)
			}
			for _, body := range bodies {
				if body != "synthetic audio" {
					t.Errorf("an attempt sent %q", body)
				}
			}
		})
	}
}

// A wait that the deadline would cut short is not started: the Candidate is told right away.
func TestRetryNeedsTimeLeft(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()
	c, err := New(Config{Key: "test", Region: "koreacentral", Timeout: 2 * time.Second}, WithEndpoint(server.URL), WithBackoff(time.Millisecond))
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	_, err = c.Transcribe(context.Background(), stt.Audio{Data: []byte("audio"), MimeType: "audio/webm"})
	if FailureReason(err) != "rate_limited" || calls.Load() != 1 || time.Since(start) > time.Second {
		t.Fatalf("reason = %q after %d calls and %s", FailureReason(err), calls.Load(), time.Since(start))
	}
}

func TestRetryAfter(t *testing.T) {
	for header, want := range map[string]time.Duration{"": 0, "3": 3 * time.Second, " 2 ": 2 * time.Second, "-1": 0, "soon": 0} {
		if got := retryAfter(header); got != want {
			t.Errorf("retryAfter(%q) = %s, want %s", header, got, want)
		}
	}
}

func TestPhraseConfidence(t *testing.T) {
	for _, tc := range []struct {
		name, phrases string
		known         bool
		want          float64
	}{
		{"weighted", `[{"text":"short","confidence":0.25,"durationMilliseconds":100},{"text":"long","confidence":0.75,"durationMilliseconds":300}]`, true, 0.625},
		{"zero", `[{"text":"word","confidence":0,"durationMilliseconds":100}]`, true, 0},
		{"empty phrase", `[{"text":" "},{"text":"word","confidence":0.75,"durationMilliseconds":100}]`, true, 0.75},
		{"missing", `[{"text":"one","confidence":0.75,"durationMilliseconds":100},{"text":"two","durationMilliseconds":100}]`, false, 0},
		{"bad type", `[{"text":"word","confidence":"bad","durationMilliseconds":100}]`, false, 0},
		{"out of range", `[{"text":"word","confidence":1.1,"durationMilliseconds":100}]`, false, 0},
		{"invalid duration", `[{"text":"word","confidence":0.75,"durationMilliseconds":0}]`, false, 0},
		{"no phrases", `[]`, false, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := phraseConfidence(json.RawMessage(tc.phrases))
			if (got != nil) != tc.known || got != nil && *got != tc.want {
				t.Fatalf("confidence = %v, want known=%t value=%v", got, tc.known, tc.want)
			}
		})
	}
}

func TestTimeout(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { time.Sleep(60 * time.Millisecond) }))
	defer server.Close()
	c, err := New(Config{Key: "test", Region: "koreacentral", Timeout: 20 * time.Millisecond}, WithEndpoint(server.URL))
	if err != nil {
		t.Fatal(err)
	}
	_, err = c.Transcribe(context.Background(), stt.Audio{Data: []byte("audio"), MimeType: "audio/wav"})
	if !errors.Is(err, context.DeadlineExceeded) || FailureReason(err) != "timeout" {
		t.Fatalf("unexpected timeout: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err = c.Transcribe(ctx, stt.Audio{Data: []byte("audio"), MimeType: "audio/wav"})
	if !errors.Is(err, context.Canceled) {
		t.Error("cancellation ignored")
	}
}

func TestConfig(t *testing.T) {
	for _, cfg := range []Config{{}, {Key: "test", Region: "invalid/region", Timeout: time.Second}, {Key: "test\n", Region: "koreacentral", Timeout: time.Second}, {Key: "test", Region: "koreacentral"}} {
		if _, err := New(cfg); err == nil {
			t.Error("invalid config accepted")
		}
	}
}

func TestParentDeadlineAndInput(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls.Add(1); time.Sleep(60 * time.Millisecond) }))
	defer server.Close()
	c, err := New(Config{Key: "test", Region: "koreacentral", Timeout: time.Second}, WithEndpoint(server.URL))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	_, err = c.Transcribe(ctx, stt.Audio{Data: []byte("audio"), MimeType: "audio/webm"})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Error("parent deadline ignored")
	}
	_, err = c.Transcribe(context.Background(), stt.Audio{})
	if !errors.Is(err, stt.ErrNoSpeech) {
		t.Error("empty audio not classified")
	}
	_, err = c.Transcribe(context.Background(), stt.Audio{Data: []byte("audio"), MimeType: "application/octet-stream"})
	if !errors.Is(err, stt.ErrUnsupportedAudio) {
		t.Error("unsupported MIME not rejected")
	}
	if calls.Load() != 1 {
		t.Error("invalid input reached provider")
	}
}

func TestLoggingDoesNotExposeEvidence(t *testing.T) {
	core, logs := observer.New(zap.DebugLevel)
	ctx := logger.ToContext(context.Background(), &logger.Logger{Logger: zap.New(core)})
	for _, status := range []int{200, 401} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"durationMilliseconds":10,"combinedPhrases":[{"text":"private-evidence"}]}`))
		}))
		c, err := New(Config{Key: "private-key", Region: "koreacentral", Timeout: time.Second}, WithEndpoint(server.URL))
		if err != nil {
			t.Fatal(err)
		}
		_, _ = c.Transcribe(ctx, stt.Audio{Data: []byte("private-audio"), MimeType: "audio/webm"})
		server.Close()
	}
	for _, entry := range logs.All() {
		encoded, err := json.Marshal(entry.ContextMap())
		if err != nil {
			t.Fatal(err)
		}
		for _, secret := range []string{"private-evidence", "private-key", "private-audio"} {
			if strings.Contains(string(encoded), secret) {
				t.Error("sensitive data leaked in logs")
			}
		}
		fields := entry.ContextMap()
		if fields["provider"] != "azure" || fields["audio_bytes"] == nil || fields["audio_duration"] == nil || fields["reason"] == nil {
			t.Error("required diagnostic fields missing")
		}
	}
	if logs.Len() != 2 {
		t.Error("missing operation logs")
	}
}
