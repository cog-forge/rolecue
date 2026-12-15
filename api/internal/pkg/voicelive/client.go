// Package voicelive is a listener client for Azure Voice Live (KAN-419, spec/SPEC-KAN-419-voice-live.md): it
// streams 16 kHz PCM and reports when speech starts and stops and what was said. It never asks the service for a
// reply, a voice or visemes. Adapted from the KAN-417 benchmark arm (internal/pkg/voicebench/arm_voicelive.go).
package voicelive

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// The deployment and API version the KAN-417 benchmark measured (Voice Live Standard tier).
const (
	APIVersion = "2026-04-10"
	Model      = "gpt-4o-mini"
	// SampleRate is the PCM16 mono rate the session is told to expect.
	SampleRate = 16000
)

const handshakeTimeout = 15 * time.Second

// EventKind is what the listener heard.
type EventKind string

const (
	SpeechStarted EventKind = "speech_started"
	SpeechStopped EventKind = "speech_stopped"
	Transcript    EventKind = "transcript"
	Error         EventKind = "error"
)

// Failure reasons, safe to show a client: they never carry provider text.
const (
	ReasonQuota   = "quota"
	ReasonAuth    = "auth"
	ReasonService = "service"
)

// Event is one thing the listener heard. Text is set for a Transcript, Reason for an Error.
type Event struct {
	Kind   EventKind
	Text   string
	Reason string
}

// failure is an error with a client-safe reason.
type failure struct{ reason string }

func (f *failure) Error() string { return "voice live: " + f.reason }

// Reason is the client-safe reason of an error from this package, ReasonService for any other error.
func Reason(err error) string {
	var f *failure
	if errors.As(err, &f) {
		return f.reason
	}
	return ReasonService
}

// URL builds the Voice Live endpoint from the Foundry endpoint as configured (AZURE_FOUNDRY_ENDPOINT): only its
// host is used.
func URL(foundryEndpoint string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(foundryEndpoint))
	if err != nil || u.Host == "" {
		return "", errors.New("voice live: invalid Foundry endpoint")
	}
	return "wss://" + u.Host + "/voice-live/realtime?api-version=" + APIVersion + "&model=" + Model, nil
}

// Session is one open Voice Live connection in the listener role.
type Session struct {
	ws     *websocket.Conn
	events chan Event
	done   chan struct{}
	write  sync.Mutex
	once   sync.Once
}

// Dial connects, configures the listener session and waits for the service to accept it.
func Dial(ctx context.Context, endpoint, apiKey string) (*Session, error) {
	ws, resp, err := websocket.DefaultDialer.DialContext(ctx, endpoint, http.Header{"api-key": {apiKey}})
	if resp != nil && resp.Body != nil {
		_ = resp.Body.Close()
	}
	if err != nil {
		if resp != nil {
			return nil, &failure{reason: statusReason(resp.StatusCode)}
		}
		return nil, &failure{reason: ReasonService}
	}
	s := &Session{ws: ws, events: make(chan Event, 64), done: make(chan struct{})}
	if err := s.handshake(ctx); err != nil {
		_ = ws.Close()
		return nil, err
	}
	go s.read()
	return s, nil
}

func statusReason(status int) string {
	switch status {
	case http.StatusUnauthorized, http.StatusForbidden:
		return ReasonAuth
	case http.StatusTooManyRequests:
		return ReasonQuota
	}
	return ReasonService
}

// sessionUpdate is the listener configuration measured in the KAN-417 benchmark: semantic turn detection, the
// filler-word filter, Azure speech transcription in English, and no reply.
func sessionUpdate() map[string]any {
	return map[string]any{"type": "session.update", "session": map[string]any{
		"modalities":                []string{"text"},
		"input_audio_format":        "pcm16",
		"input_audio_sampling_rate": SampleRate,
		"input_audio_transcription": map[string]any{"model": "azure-speech", "language": "en"},
		"turn_detection": map[string]any{
			"type": "azure_semantic_vad", "silence_duration_ms": 500, "remove_filler_words": true,
			"languages": []string{"en"}, "create_response": false,
		},
	}}
}

type wireEvent struct {
	Type       string `json:"type"`
	Transcript string `json:"transcript"`
	Error      struct {
		Code string `json:"code"`
	} `json:"error"`
}

func (s *Session) handshake(ctx context.Context) error {
	if err := s.send(sessionUpdate()); err != nil {
		return &failure{reason: ReasonService}
	}
	deadline := time.Now().Add(handshakeTimeout)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	_ = s.ws.SetReadDeadline(deadline)
	defer func() { _ = s.ws.SetReadDeadline(time.Time{}) }()
	for {
		var e wireEvent
		if err := s.ws.ReadJSON(&e); err != nil {
			return &failure{reason: ReasonService}
		}
		switch e.Type {
		case "session.updated":
			return nil
		case "error":
			return &failure{reason: codeReason(e.Error.Code)}
		}
	}
}

func codeReason(code string) string {
	switch {
	case strings.Contains(code, "rate_limit"), strings.Contains(code, "quota"), strings.Contains(code, "too_many"):
		return ReasonQuota
	case strings.Contains(code, "auth"), strings.Contains(code, "forbidden"):
		return ReasonAuth
	}
	return ReasonService
}

func (s *Session) read() {
	defer close(s.events)
	for {
		_, data, err := s.ws.ReadMessage()
		if err != nil {
			return
		}
		var e wireEvent
		if json.Unmarshal(data, &e) != nil {
			continue
		}
		var out Event
		switch e.Type {
		case "input_audio_buffer.speech_started":
			out = Event{Kind: SpeechStarted}
		case "input_audio_buffer.speech_stopped":
			out = Event{Kind: SpeechStopped}
		case "conversation.item.input_audio_transcription.completed":
			out = Event{Kind: Transcript, Text: strings.TrimSpace(e.Transcript)}
		case "error":
			out = Event{Kind: Error, Reason: codeReason(e.Error.Code)}
		default:
			continue
		}
		// A reader that stopped listening after Close must not block this goroutine forever.
		select {
		case s.events <- out:
		case <-s.done:
			return
		}
	}
}

func (s *Session) send(v any) error {
	s.write.Lock()
	defer s.write.Unlock()
	return s.ws.WriteJSON(v)
}

// Append streams a chunk of 16 kHz mono PCM16.
func (s *Session) Append(pcm []byte) error {
	return s.send(map[string]any{"type": "input_audio_buffer.append", "audio": base64.StdEncoding.EncodeToString(pcm)})
}

// Events delivers what the listener heard. It is closed when the connection ends.
func (s *Session) Events() <-chan Event { return s.events }

// Close ends the connection; Events is closed once the reader stops.
func (s *Session) Close() error {
	var err error
	s.once.Do(func() {
		close(s.done)
		err = s.ws.Close()
	})
	return err
}
