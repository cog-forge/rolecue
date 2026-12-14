package voicebench

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

// VoiceLiveAPIVersion is the GA API version of the Voice Live reference this harness was written against.
const VoiceLiveAPIVersion = "2026-04-10"

// VLConfig describes one Voice Live session.
type VLConfig struct {
	URL          string // full wss URL; build with VoiceLiveURL
	Key          string
	Model        string
	Voice        string // an Azure standard voice, needed for viseme output
	Instructions string
	Reply        bool // create_response: the model answers the turn (B-full); off for the STT and VAD role
	SilenceMs    int
	RemoveFiller bool
	Tier         string // lite, std or pro, for the price estimate
}

// VoiceLiveURL builds the endpoint from the Foundry endpoint of the environment (any path is ignored).
func VoiceLiveURL(foundryEndpoint, model string) (string, error) {
	u, err := url.Parse(foundryEndpoint)
	if err != nil || u.Host == "" {
		return "", errors.New("invalid Foundry endpoint")
	}
	return "wss://" + u.Host + "/voice-live/realtime?api-version=" + VoiceLiveAPIVersion + "&model=" + url.QueryEscape(model), nil
}

// VoiceLiveArm is arm B. The clip is streamed at real time and the service decides by itself when the turn
// ended, which is the point of Voice Live.
type VoiceLiveArm struct {
	Label  string // arm name in the capture; default "b"
	Cfg    VLConfig
	Clock  Clock
	Settle time.Duration // how long to wait for the reply after the audio, default 12 s
	Idle   time.Duration // silence after the audio that ends a run with nothing more to say, default 4 s
}

func (a *VoiceLiveArm) Name() string {
	if a.Label != "" {
		return a.Label
	}
	return "b"
}
func (a *VoiceLiveArm) Kind() string { return "voicelive" }

func (a *VoiceLiveArm) Seconds(in Input) float64 { return float64(in.Clip.Audio.DurationMs()) / 1000 }

type vlEvent struct {
	Type       string `json:"type"`
	Transcript string `json:"transcript"`
	Delta      string `json:"delta"`
	OffsetMs   int64  `json:"audio_offset_ms"`
	VisemeID   int    `json:"viseme_id"`
	Error      struct {
		Code string `json:"code"`
	} `json:"error"`
	atMs int64
	raw  []byte
}

type vlConn struct {
	ws   *websocket.Conn
	evs  chan vlEvent
	done chan struct{}
}

func (a *VoiceLiveArm) dial(ctx context.Context, sw *Stopwatch) (*vlConn, int64, error) {
	clock := a.clockOrReal()
	t0 := clock.Now()
	hdr := map[string][]string{"api-key": {a.Cfg.Key}}
	ws, resp, err := websocket.DefaultDialer.DialContext(ctx, a.Cfg.URL, hdr)
	if resp != nil && resp.Body != nil {
		_ = resp.Body.Close()
	}
	if err != nil {
		reason := "connection"
		if resp != nil {
			switch resp.StatusCode {
			case 401, 403:
				reason = "auth"
			case 404:
				reason = "not_found"
			case 429:
				reason = "quota"
			}
		}
		return nil, 0, errors.New(reason)
	}
	c := &vlConn{ws: ws, evs: make(chan vlEvent, 4096), done: make(chan struct{})}
	go c.read(sw)
	setup := clock.Now().Sub(t0).Milliseconds()
	return c, setup, nil
}

func (a *VoiceLiveArm) clockOrReal() Clock {
	if a.Clock.Now == nil {
		return RealClock()
	}
	return a.Clock
}

func (c *vlConn) read(sw *Stopwatch) {
	defer close(c.evs)
	for {
		_, data, err := c.ws.ReadMessage()
		if err != nil {
			return
		}
		var e vlEvent
		if json.Unmarshal(data, &e) != nil {
			continue
		}
		e.atMs, e.raw = sw.Ms(), data
		c.evs <- e
	}
}

func (c *vlConn) send(v any) error { return c.ws.WriteJSON(v) }

func (c *vlConn) close() { _ = c.ws.Close() }

func (a *VoiceLiveArm) sessionUpdate() map[string]any {
	td := map[string]any{"type": "azure_semantic_vad", "silence_duration_ms": max(a.Cfg.SilenceMs, 500),
		"create_response": a.Cfg.Reply, "remove_filler_words": a.Cfg.RemoveFiller, "interrupt_response": true}
	if a.Cfg.RemoveFiller {
		td["languages"] = []string{"en"} // improves the filler-word filter, per the Voice Live reference
	}
	s := map[string]any{
		"modalities":                []string{"text", "audio"},
		"instructions":              a.Cfg.Instructions,
		"input_audio_format":        "pcm16",
		"output_audio_format":       "pcm16",
		"input_audio_sampling_rate": 16000,
		"input_audio_transcription": map[string]any{"model": "azure-speech", "language": "en"},
		"turn_detection":            td,
		"animation":                 map[string]any{"outputs": []string{"viseme_id"}},
	}
	if a.Cfg.Voice != "" {
		s["voice"] = map[string]any{"name": a.Cfg.Voice, "type": "azure-standard"}
	}
	return map[string]any{"type": "session.update", "session": s}
}

// handshake waits for session.updated.
func (a *VoiceLiveArm) handshake(ctx context.Context, c *vlConn) error {
	_, err := a.handshakeRaw(ctx, c)
	return err
}

// handshakeRaw sends session.update and returns the body of session.updated.
func (a *VoiceLiveArm) handshakeRaw(ctx context.Context, c *vlConn) ([]byte, error) {
	if err := c.send(a.sessionUpdate()); err != nil {
		return nil, errors.New("connection")
	}
	timeout := time.NewTimer(15 * time.Second)
	defer timeout.Stop()
	for {
		select {
		case e, ok := <-c.evs:
			if !ok {
				return nil, errors.New("connection")
			}
			switch e.Type {
			case "session.updated":
				return e.raw, nil
			case "error":
				return nil, errors.New(classifyVLError(e.Error.Code))
			}
		case <-timeout.C:
			return nil, errors.New("timeout")
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

func classifyVLError(code string) string {
	switch {
	case strings.Contains(code, "rate_limit"), strings.Contains(code, "quota"), strings.Contains(code, "too_many"):
		return "quota"
	case strings.Contains(code, "auth"), strings.Contains(code, "forbidden"):
		return "auth"
	case code == "":
		return "service"
	}
	return "service:" + sanitize(code)
}

func sanitize(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '_' || r == '.' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func (a *VoiceLiveArm) Run(ctx context.Context, in Input) Run {
	run := Run{Arm: a.Name(), Scenario: in.Scenario, ClipID: in.Clip.ID, Group: in.Clip.Group, Repeat: in.Repeat,
		Reference: in.Clip.Reference, Marks: NewMarks(in.Clip.StartMs, in.Clip.EoSMs)}
	clock := a.clockOrReal()
	sw := NewStopwatch(clock)
	c, setup, err := a.dial(ctx, sw)
	if err != nil {
		run.Status, run.Reason = StatusError, err.Error()
		return run
	}
	defer c.close()
	run.Note = fmt.Sprintf("setup_ms=%d", setup)
	if err := a.handshake(ctx, c); err != nil {
		run.Status, run.Reason = StatusError, err.Error()
		return run
	}
	pcm := in.Clip.Audio.Resample(16000).PCM()
	werr := make(chan error, 1)
	go func() {
		werr <- Pace(ctx, pcm, 32000, 100, clock, sw, func(chunk []byte) error {
			return c.send(map[string]any{"type": "input_audio_buffer.append", "audio": base64.StdEncoding.EncodeToString(chunk)})
		})
	}()
	a.collect(ctx, c, &run, werr)
	fillFromEvents(&run)
	switch {
	case run.Reason != "" && run.Marks.Final == Unset && run.Marks.ReplyStart == Unset:
		run.Status = StatusError
		if run.Reason == "timeout" {
			run.Status = StatusTimeout
		}
	case run.Marks.Final == Unset && !hasKind(run.Events, "speech_start"):
		run.Status, run.Reason = StatusNoSpeech, "no_speech"
	default:
		run.Status = StatusOK
	}
	return run
}

// collect reads events until the run is over: the reply is done, or nothing happened for Idle after the
// audio, or Settle passed.
func (a *VoiceLiveArm) collect(ctx context.Context, c *vlConn, run *Run, writeErr <-chan error) {
	settle, idle := a.Settle, a.Idle
	if settle == 0 {
		settle = 12 * time.Second
	}
	if idle == 0 {
		idle = 4 * time.Second
	}
	var audioEnded bool
	var idleTimer <-chan time.Time
	var settleTimer <-chan time.Time
	var pcmBytes int
	newResponse := true
	finish := func() { run.ReplyAudioMs = int64(pcmBytes) * 1000 / (24000 * 2) }
	for {
		select {
		case err := <-writeErr:
			writeErr = nil
			if err != nil {
				run.Reason = "write"
				return
			}
			audioEnded = true
			settleTimer = time.After(settle)
			idleTimer = time.After(idle)
		case e, ok := <-c.evs:
			if !ok {
				if run.Reason == "" && run.Marks.Final == Unset {
					run.Reason = "connection"
				}
				finish()
				return
			}
			if audioEnded {
				idleTimer = time.After(idle)
			}
			switch e.Type {
			case "input_audio_buffer.speech_started":
				run.Events = append(run.Events, Event{Kind: "speech_start", AtMs: e.atMs})
			case "input_audio_buffer.speech_stopped":
				run.Events = append(run.Events, Event{Kind: "speech_end", AtMs: e.atMs})
			case "conversation.item.input_audio_transcription.delta":
				run.Events = append(run.Events, Event{Kind: "partial", AtMs: e.atMs, Text: e.Delta})
			case "conversation.item.input_audio_transcription.completed":
				run.Events = append(run.Events, Event{Kind: "final", AtMs: e.atMs, Text: strings.TrimSpace(e.Transcript)})
			case "response.created":
				newResponse = true
			case "response.audio.delta":
				if newResponse {
					newResponse = false
					run.Events = append(run.Events, Event{Kind: "reply_audio", AtMs: e.atMs})
					if run.Marks.ReplyStart == Unset && e.atMs >= run.Marks.EndOfSpeech {
						run.Marks.ReplyStart = e.atMs
					}
				}
				if b, err := base64.StdEncoding.DecodeString(e.Delta); err == nil {
					pcmBytes += len(b)
				}
			case "response.animation_viseme.delta":
				run.Visemes = append(run.Visemes, Viseme{OffsetMs: e.OffsetMs, ID: e.VisemeID})
			case "response.done":
				in, out := usageTokens(e.raw)
				run.AudioInTokens += in
				run.AudioOutTok += out
				// a reply that finishes before the audio ended answers a cut turn; the answer to the whole is the
				// one that ends after the end of speech
				if audioEnded && e.atMs >= run.Marks.EndOfSpeech {
					finish()
					return
				}
			case "error":
				run.Reason = classifyVLError(e.Error.Code)
				if run.Reason == "quota" {
					finish()
					return
				}
			}
		case <-idleTimer:
			finish()
			return
		case <-settleTimer:
			if run.Marks.Final == Unset {
				run.Reason = "timeout"
			}
			finish()
			return
		case <-ctx.Done():
			run.Reason = "canceled"
			return
		}
	}
}

// usageTokens reads the audio token counts of a response.done event.
func usageTokens(raw []byte) (audioIn, audioOut int) {
	var v struct {
		Response struct {
			Usage struct {
				InputTokens  int `json:"input_tokens"`
				OutputTokens int `json:"output_tokens"`
				InDetails    struct {
					Audio int `json:"audio_tokens"`
				} `json:"input_token_details"`
				OutDetails struct {
					Audio int `json:"audio_tokens"`
				} `json:"output_token_details"`
			} `json:"usage"`
		} `json:"response"`
	}
	if json.Unmarshal(raw, &v) != nil {
		return 0, 0
	}
	u := v.Response.Usage
	return u.InDetails.Audio, u.OutDetails.Audio
}

// Speech is what Voice Live said for scenario S8.
type Speech struct {
	FirstAudioMs int64 // from sending response.create to the first audio
	AudioMs      int64
	PCM          Audio // 24 kHz
	Visemes      []Viseme
	AudioOutTok  int
	AudioInTok   int
	Status       string
	Reason       string
}

// Speak asks the service to say text, with viseme output, and records what comes back.
func (a *VoiceLiveArm) Speak(ctx context.Context, text string) Speech {
	clock := a.clockOrReal()
	sw := NewStopwatch(clock)
	var out Speech
	c, _, err := a.dial(ctx, sw)
	if err != nil {
		out.Status, out.Reason = StatusError, err.Error()
		return out
	}
	defer c.close()
	if err := a.handshake(ctx, c); err != nil {
		out.Status, out.Reason = StatusError, err.Error()
		return out
	}
	sw.Start()
	_ = c.send(map[string]any{"type": "response.create", "response": map[string]any{
		"modalities":   []string{"audio", "text"},
		"instructions": "Say exactly the following text, word for word, and nothing else: " + text,
	}})
	timeout := time.After(30 * time.Second)
	var pcm []byte
	for {
		select {
		case e, ok := <-c.evs:
			if !ok {
				out.Status, out.Reason = StatusError, "connection"
				return out
			}
			switch e.Type {
			case "response.audio.delta":
				if out.FirstAudioMs == 0 {
					out.FirstAudioMs = max(e.atMs, 1)
				}
				if b, err := base64.StdEncoding.DecodeString(e.Delta); err == nil {
					pcm = append(pcm, b...)
				}
			case "response.animation_viseme.delta":
				out.Visemes = append(out.Visemes, Viseme{OffsetMs: e.OffsetMs, ID: e.VisemeID})
			case "response.done":
				out.AudioInTok, out.AudioOutTok = usageTokens(e.raw)
				out.PCM = pcmToAudio(pcm, 24000)
				out.AudioMs = out.PCM.DurationMs()
				out.Status = StatusOK
				return out
			case "error":
				out.Status, out.Reason = StatusError, classifyVLError(e.Error.Code)
				return out
			}
		case <-timeout:
			out.Status, out.Reason = StatusTimeout, "timeout"
			return out
		case <-ctx.Done():
			out.Status, out.Reason = StatusError, "canceled"
			return out
		}
	}
}

func pcmToAudio(b []byte, rate int) Audio {
	a := Audio{Rate: rate, Samples: make([]int16, len(b)/2)}
	for i := range a.Samples {
		a.Samples[i] = int16(uint16(b[2*i]) | uint16(b[2*i+1])<<8)
	}
	return a
}
