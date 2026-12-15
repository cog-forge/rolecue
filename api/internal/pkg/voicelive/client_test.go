package voicelive

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// fakeService speaks the part of the Voice Live protocol a listener uses. After the session.update it runs
// script, which may write events; it records every message the client sent.
type fakeService struct {
	srv      *httptest.Server
	mu       sync.Mutex
	received []map[string]any
	header   http.Header
}

func newFakeService(t *testing.T, script func(c *websocket.Conn)) *fakeService {
	t.Helper()
	f := &fakeService{}
	up := websocket.Upgrader{}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.header = r.Header.Clone()
		f.mu.Unlock()
		if r.Header.Get("api-key") != "k" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		c, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer func() { _ = c.Close() }()
		for {
			var m map[string]any
			if err := c.ReadJSON(&m); err != nil {
				return
			}
			f.mu.Lock()
			f.received = append(f.received, m)
			f.mu.Unlock()
			if m["type"] == "session.update" {
				_ = c.WriteJSON(map[string]any{"type": "session.updated"})
				if script != nil {
					script(c)
				}
			}
		}
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeService) url() string { return "ws" + strings.TrimPrefix(f.srv.URL, "http") }

func (f *fakeService) messages() []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]map[string]any(nil), f.received...)
}

func next(t *testing.T, s *Session) Event {
	t.Helper()
	select {
	case e, ok := <-s.Events():
		if !ok {
			t.Fatal("events closed")
		}
		return e
	case <-time.After(2 * time.Second):
		t.Fatal("no event")
	}
	return Event{}
}

func TestURLFromFoundryEndpoint(t *testing.T) {
	got, err := URL("https://rolecue-ai-foundry.services.ai.azure.com/api/projects/p/openai/v1/responses")
	want := "wss://rolecue-ai-foundry.services.ai.azure.com/voice-live/realtime?api-version=2026-04-10&model=gpt-4o-mini"
	if err != nil || got != want {
		t.Fatalf("URL = %q, %v; want %q", got, err, want)
	}
	if _, err := URL("not a url"); err == nil {
		t.Fatal("an endpoint without a host must be refused")
	}
}

func TestDialSendsListenerSession(t *testing.T) {
	f := newFakeService(t, nil)
	s, err := Dial(context.Background(), f.url(), "k")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	if err := s.Append([]byte{1, 2, 3, 4}); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for len(f.messages()) < 2 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	got := f.messages()
	if len(got) < 2 || got[0]["type"] != "session.update" || got[1]["type"] != "input_audio_buffer.append" {
		t.Fatalf("messages = %v", got)
	}
	session := got[0]["session"].(map[string]any)
	td := session["turn_detection"].(map[string]any)
	if td["create_response"] != false || td["type"] != "azure_semantic_vad" || td["silence_duration_ms"] != float64(500) ||
		td["remove_filler_words"] != true {
		t.Errorf("turn_detection = %v", td)
	}
	if m := session["modalities"].([]any); len(m) != 1 || m[0] != "text" {
		t.Errorf("modalities = %v", m)
	}
	if _, ok := session["voice"]; ok {
		t.Error("a listener has no voice")
	}
	if _, ok := session["animation"]; ok {
		t.Error("a listener has no animation")
	}
	if session["input_audio_sampling_rate"] != float64(16000) {
		t.Errorf("sampling rate = %v", session["input_audio_sampling_rate"])
	}
	if got[1]["audio"] != base64.StdEncoding.EncodeToString([]byte{1, 2, 3, 4}) {
		t.Errorf("audio = %v", got[1]["audio"])
	}
}

func TestDialRefusedKeyIsAuth(t *testing.T) {
	f := newFakeService(t, nil)
	_, err := Dial(context.Background(), f.url(), "wrong")
	if err == nil || Reason(err) != ReasonAuth {
		t.Fatalf("err = %v, reason %q", err, Reason(err))
	}
}

func TestEventsMapped(t *testing.T) {
	f := newFakeService(t, func(c *websocket.Conn) {
		_ = c.WriteJSON(map[string]any{"type": "input_audio_buffer.speech_started", "audio_start_ms": 10})
		_ = c.WriteJSON(map[string]any{"type": "response.text.delta", "delta": "ignored"})
		_ = c.WriteJSON(map[string]any{"type": "input_audio_buffer.speech_stopped"})
		_ = c.WriteJSON(map[string]any{"type": "conversation.item.input_audio_transcription.completed", "transcript": " Do you mean Kafka? "})
	})
	s, err := Dial(context.Background(), f.url(), "k")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	for _, want := range []Event{{Kind: SpeechStarted}, {Kind: SpeechStopped}, {Kind: Transcript, Text: "Do you mean Kafka?"}} {
		if got := next(t, s); got != want {
			t.Fatalf("event = %+v, want %+v", got, want)
		}
	}
}

func TestErrorClassified(t *testing.T) {
	f := newFakeService(t, func(c *websocket.Conn) {
		_ = c.WriteJSON(map[string]any{"type": "error", "error": map[string]any{"code": "rate_limit_exceeded"}})
		_ = c.WriteJSON(map[string]any{"type": "error", "error": map[string]any{"code": "something_else"}})
	})
	s, err := Dial(context.Background(), f.url(), "k")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	if got := next(t, s); got != (Event{Kind: Error, Reason: ReasonQuota}) {
		t.Fatalf("event = %+v", got)
	}
	if got := next(t, s); got != (Event{Kind: Error, Reason: ReasonService}) {
		t.Fatalf("event = %+v", got)
	}
}

func TestEventsCloseWhenTheServiceHangsUp(t *testing.T) {
	f := newFakeService(t, func(c *websocket.Conn) { _ = c.Close() })
	s, err := Dial(context.Background(), f.url(), "k")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	select {
	case _, ok := <-s.Events():
		if ok {
			t.Fatal("expected the channel to close")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("events not closed")
	}
}
