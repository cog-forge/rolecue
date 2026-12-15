package voicebench

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// fakeVoiceLive speaks just enough of the protocol: after N audio chunks it reports speech, a transcript,
// audio with visemes and response.done.
func fakeVoiceLive(t *testing.T, speechAfter, stopAfter int, behave func(c *websocket.Conn, chunks int) bool) (*httptest.Server, func() []map[string]any) {
	t.Helper()
	var mu sync.Mutex // the handler runs on the server's goroutine; the test reads after the run
	var received []map[string]any
	up := websocket.Upgrader{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("api-key") != "k" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		c, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer func() { _ = c.Close() }()
		_ = c.WriteJSON(map[string]any{"type": "session.created"})
		chunks := 0
		for {
			var m map[string]any
			if err := c.ReadJSON(&m); err != nil {
				return
			}
			mu.Lock()
			received = append(received, m)
			mu.Unlock()
			switch m["type"] {
			case "session.update":
				_ = c.WriteJSON(map[string]any{"type": "session.updated"})
			case "input_audio_buffer.append":
				chunks++
				if !behave(c, chunks) {
					return
				}
			case "response.create":
				pcm := base64.StdEncoding.EncodeToString(make([]byte, 24000*2/2)) // 0.5 s
				_ = c.WriteJSON(map[string]any{"type": "response.audio.delta", "delta": pcm})
				_ = c.WriteJSON(map[string]any{"type": "response.animation_viseme.delta", "audio_offset_ms": 0, "viseme_id": 0})
				_ = c.WriteJSON(map[string]any{"type": "response.animation_viseme.delta", "audio_offset_ms": 480, "viseme_id": 0})
				_ = c.WriteJSON(map[string]any{"type": "response.done", "response": map[string]any{"usage": map[string]any{
					"output_token_details": map[string]any{"audio_tokens": 12}}}})
			}
		}
	}))
	t.Cleanup(srv.Close)
	return srv, func() []map[string]any {
		mu.Lock()
		defer mu.Unlock()
		return append([]map[string]any(nil), received...)
	}
}

func wsURL(srv *httptest.Server) string { return "ws" + strings.TrimPrefix(srv.URL, "http") }

func scripted(speechAt, endAt int) func(*websocket.Conn, int) bool {
	return func(c *websocket.Conn, n int) bool {
		switch n {
		case speechAt:
			_ = c.WriteJSON(map[string]any{"type": "input_audio_buffer.speech_started"})
		case endAt:
			_ = c.WriteJSON(map[string]any{"type": "input_audio_buffer.speech_stopped"})
			_ = c.WriteJSON(map[string]any{"type": "conversation.item.input_audio_transcription.completed", "transcript": " will we ever forget it "})
			_ = c.WriteJSON(map[string]any{"type": "response.audio.delta", "delta": base64.StdEncoding.EncodeToString(make([]byte, 4800))})
			_ = c.WriteJSON(map[string]any{"type": "response.done", "response": map[string]any{"usage": map[string]any{
				"input_token_details": map[string]any{"audio_tokens": 40}, "output_token_details": map[string]any{"audio_tokens": 9}}}})
		}
		return true
	}
}

func TestVoiceLiveArmMarksAndUsage(t *testing.T) {
	srv, got := fakeVoiceLive(t, 3, 12, scripted(3, 12))
	arm := &VoiceLiveArm{Cfg: VLConfig{URL: wsURL(srv), Key: "k", Reply: true, Voice: "en-US-AvaNeural"}, Clock: virtualClockWithRealSleep(), Idle: time.Second}
	clip := testClip()
	run := arm.Run(context.Background(), Input{Clip: clip, Scenario: "S2"})
	if run.Status != StatusOK || run.Hypothesis != "will we ever forget it" {
		t.Fatalf("%+v", run)
	}
	if run.Marks.ReplyStart == Unset || run.Marks.Final == Unset || run.Marks.Final > run.Marks.ReplyStart {
		t.Fatalf("marks %+v", run.Marks)
	}
	if run.AudioInTokens != 40 || run.AudioOutTok != 9 {
		t.Fatalf("usage %d %d", run.AudioInTokens, run.AudioOutTok)
	}
	if !hasKind(run.Events, "speech_start") || !strings.HasPrefix(run.Note, "setup_ms=") {
		t.Fatalf("events %+v note %q", run.Events, run.Note)
	}
	// the session asked for viseme output and semantic VAD with the reply switch on
	var upd map[string]any
	for _, m := range got() {
		if m["type"] == "session.update" {
			upd = m["session"].(map[string]any)
		}
	}
	td := upd["turn_detection"].(map[string]any)
	if td["create_response"] != true || td["type"] != "azure_semantic_vad" {
		t.Fatalf("turn detection %v", td)
	}
	if b, _ := json.Marshal(upd["animation"]); !strings.Contains(string(b), "viseme_id") {
		t.Fatalf("animation %s", b)
	}
}

// virtualClockWithRealSleep keeps pacing instant (no real sleeping) while time still moves for the stopwatch.
func virtualClockWithRealSleep() Clock {
	var mu sync.Mutex // Now is read by the reader goroutine while Sleep runs in the pacer
	now := time.Now()
	return Clock{
		Now: func() time.Time {
			mu.Lock()
			defer mu.Unlock()
			return now
		},
		Sleep: func(_ context.Context, d time.Duration) {
			mu.Lock()
			defer mu.Unlock()
			now = now.Add(d)
		},
	}
}

func TestVoiceLiveArmFalseInterruptionOnDistractor(t *testing.T) {
	srv, _ := fakeVoiceLive(t, 2, 0, func(c *websocket.Conn, n int) bool {
		if n == 2 {
			_ = c.WriteJSON(map[string]any{"type": "input_audio_buffer.speech_started"})
		}
		return true
	})
	arm := &VoiceLiveArm{Cfg: VLConfig{URL: wsURL(srv), Key: "k"}, Clock: virtualClockWithRealSleep(), Idle: 300 * time.Millisecond}
	run := arm.Run(context.Background(), Input{Clip: testClip(), Scenario: "S6"})
	if !Interrupted(run.Events) {
		t.Fatalf("speech_started on a distractor must count: %+v", run)
	}
}

func TestVoiceLiveArmAuthFailureAndSpeak(t *testing.T) {
	srv, _ := fakeVoiceLive(t, 0, 0, func(*websocket.Conn, int) bool { return true })
	bad := &VoiceLiveArm{Cfg: VLConfig{URL: wsURL(srv), Key: "wrong"}}
	if run := bad.Run(context.Background(), Input{Clip: testClip()}); run.Status != StatusError || run.Reason != "auth" {
		t.Fatalf("%+v", run)
	}
	ok := &VoiceLiveArm{Cfg: VLConfig{URL: wsURL(srv), Key: "k", Voice: "en-US-AvaNeural"}}
	sp := ok.Speak(context.Background(), "How would you design a retry queue?")
	if sp.Status != StatusOK || sp.AudioMs != 500 || len(sp.Visemes) != 2 || sp.AudioOutTok != 12 {
		t.Fatalf("%+v", sp)
	}
}

func TestVoiceLiveURL(t *testing.T) {
	u, err := VoiceLiveURL("https://acct.services.ai.azure.com/api/projects/p/openai/v1/responses", "gpt-4o-mini")
	if err != nil || u != "wss://acct.services.ai.azure.com/voice-live/realtime?api-version="+VoiceLiveAPIVersion+"&model=gpt-4o-mini" {
		t.Fatalf("%q %v", u, err)
	}
	if _, err := VoiceLiveURL("nonsense", "m"); err == nil {
		t.Fatal("must reject a bad endpoint")
	}
}

func TestVoiceLiveWaitsForTheEndOfTheAnswerAndCountsEarlyReplies(t *testing.T) {
	// the service answers a cut turn after 3 chunks, then hears the rest and transcribes it at the end
	srv, _ := fakeVoiceLive(t, 0, 0, func(c *websocket.Conn, n int) bool {
		switch n {
		case 3:
			_ = c.WriteJSON(map[string]any{"type": "conversation.item.input_audio_transcription.completed", "transcript": "will we"})
			_ = c.WriteJSON(map[string]any{"type": "response.created"})
			_ = c.WriteJSON(map[string]any{"type": "response.audio.delta", "delta": base64.StdEncoding.EncodeToString(make([]byte, 480))})
			_ = c.WriteJSON(map[string]any{"type": "response.done", "response": map[string]any{}})
		case 7:
			_ = c.WriteJSON(map[string]any{"type": "conversation.item.input_audio_transcription.completed", "transcript": "ever forget it"})
			_ = c.WriteJSON(map[string]any{"type": "response.created"})
			_ = c.WriteJSON(map[string]any{"type": "response.audio.delta", "delta": base64.StdEncoding.EncodeToString(make([]byte, 480))})
			_ = c.WriteJSON(map[string]any{"type": "response.done", "response": map[string]any{}})
		}
		return true
	})
	arm := &VoiceLiveArm{Cfg: VLConfig{URL: wsURL(srv), Key: "k", Reply: true}, Idle: 2 * time.Second} // real clock: arrival times matter
	a := Concat(Silence(16000, 100), tone(16000, 400, 6000), Silence(16000, 300))
	s0, e0, _ := SpeechSpan(a)
	clip := Clip{ID: "x", Group: "vi", Audio: a, Reference: "will we ever forget it", StartMs: s0, EoSMs: e0}
	run := arm.Run(context.Background(), Input{Clip: clip, Scenario: "S2"})
	if run.Hypothesis != "will we ever forget it" {
		t.Fatalf("the run must wait for the rest of the answer: %q", run.Hypothesis)
	}
	if PrematureReplies(run.Events, run.Marks.EndOfSpeech) != 1 || PrematureFinals(run.Events, run.Marks.EndOfSpeech) != 1 {
		t.Fatalf("early reply %d, early final %d, events %+v", PrematureReplies(run.Events, run.Marks.EndOfSpeech), PrematureFinals(run.Events, run.Marks.EndOfSpeech), run.Events)
	}
	if run.Marks.ReplyStart == Unset || run.Marks.ReplyStart < run.Marks.EndOfSpeech {
		t.Fatalf("the reply that counts starts after the end of speech: %+v", run.Marks)
	}
}
