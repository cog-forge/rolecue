package voicebench

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os/exec"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

// InterviewVoice is the Azure voice the runtime documentation uses for the interviewer.
const InterviewVoice = "en-US-AvaMultilingualNeural"

// Questions are six interviewer questions of about 250 characters, the text of scenario S8 and the
// avatar audio of S5 and S6.
var Questions = []string{
	"Imagine a payment service that receives the same request twice because a client retried after a timeout. How would you make sure the customer is charged only once, and where in the system would you enforce that guarantee?",
	"You run a PostgreSQL primary with two read replicas and users complain that they sometimes do not see data they just saved. Walk me through why that happens and what options you have to fix it without sending every read to the primary.",
	"A background worker that sends emails keeps crashing halfway through a batch of ten thousand messages. How would you redesign it so that a restart neither skips recipients nor sends duplicates, and how would you monitor it in production?",
	"Tell me about a time you disagreed with a teammate on a technical decision. What was at stake, how did you handle the conversation, and what would you do differently if you faced the same situation again today?",
	"Suppose an API endpoint that used to answer in two hundred milliseconds now takes four seconds under load. Describe the steps you would take to find the cause, starting from the first metric you would look at.",
	"Your team wants to move a monolith to microservices. What questions would you ask before agreeing, which part would you extract first, and how would you keep the data consistent while both versions are running?",
}

// TechScripts are the S4 scripts with the marked technical terms inside them.
var TechScripts = []struct {
	Text  string
	Terms []string
}{
	{"To make the queue consumer idempotent, I store a deduplication key with every message and check it before processing. That way a retry after a timeout never charges the customer twice, even with at least once delivery.",
		[]string{"idempotent", "deduplication", "at least once"}},
	{"We run the services on Kubernetes with a PostgreSQL primary and two replicas. Reads go to the replicas, but anything that needs read your writes consistency stays on the primary.",
		[]string{"Kubernetes", "PostgreSQL", "replicas"}},
	{"Exactly once delivery is really at least once delivery plus idempotent handlers. I would use an outbox table in PostgreSQL and a background worker that publishes events and retries with exponential backoff.",
		[]string{"idempotent", "outbox", "PostgreSQL", "exponential backoff"}},
}

// TermMisses counts the marked terms that do not appear, as a word sequence, in the hypothesis.
func TermMisses(terms []string, hypothesis string) (missed, total int) {
	hyp := " " + strings.Join(splitWords(normalize(hypothesis)), " ") + " "
	for _, t := range terms {
		total++
		if !strings.Contains(hyp, " "+strings.Join(splitWords(normalize(t)), " ")+" ") {
			missed++
		}
	}
	return missed, total
}

func normalize(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			b.WriteRune(r)
		} else {
			b.WriteRune(' ')
		}
	}
	return b.String()
}

// PCMSynth turns text into 24 kHz PCM through the Speech REST endpoint. It is used only to make benchmark
// inputs (technical scripts, "yeah", the avatar's echo); the runtime adapters are measured separately.
type PCMSynth struct {
	Key, Region string
	BaseURL     string // test hook; default is the regional endpoint
	HTTP        *http.Client
}

// Synthesize speaks text with voice and returns the audio.
func (p *PCMSynth) Synthesize(ctx context.Context, voice, text string) (Audio, error) {
	base := p.BaseURL
	if base == "" {
		base = "https://" + p.Region + ".tts.speech.microsoft.com/cognitiveservices/v1"
	}
	var esc bytes.Buffer
	if err := xml.EscapeText(&esc, []byte(text)); err != nil {
		return Audio{}, err
	}
	ssml := fmt.Sprintf(`<speak version="1.0" xml:lang="en-US"><voice name="%s">%s</voice></speak>`, voice, esc.String())
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base, strings.NewReader(ssml))
	if err != nil {
		return Audio{}, err
	}
	req.Header.Set("Ocp-Apim-Subscription-Key", p.Key)
	req.Header.Set("Content-Type", "application/ssml+xml")
	req.Header.Set("X-Microsoft-OutputFormat", "riff-24khz-16bit-mono-pcm")
	req.Header.Set("User-Agent", "voicebench")
	client := p.HTTP
	if client == nil {
		client = &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	resp, err := client.Do(req)
	if err != nil {
		return Audio{}, errors.New("tts request failed")
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return Audio{}, fmt.Errorf("tts HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return Audio{}, err
	}
	return ReadWAV(raw)
}

// TTSRun is one synthesis of the runtime's TTS path (scenario S8).
type TTSRun struct {
	Path       string // sdk, rest or voicelive
	Question   int
	Chars      int
	ElapsedMs  int64 // time to complete audio; the runtime delivers whole audio, so this is the wait
	FirstMs    int64 // voicelive only: time to the first audio chunk
	AudioMs    int64
	Visemes    []Viseme
	Check      VisemeCheck
	Status     string
	Reason     string
	AudioOutTk int
}

// mp3BitsPerSecond is the constant bit rate of the runtime's output format (48 kHz, 192 kbps mono MP3).
const mp3BitsPerSecond = 192000

// RunTTS measures one Synthesize call of a runtime adapter and checks its visemes against the audio.
func RunTTS(ctx context.Context, synth tts.Synthesizer, path string, q int, text, voice string, clock Clock) TTSRun {
	run := TTSRun{Path: path, Question: q, Chars: len(text)}
	t0 := clock.Now()
	res, err := synth.Synthesize(ctx, tts.Request{Text: text, ProviderVoiceID: voice})
	run.ElapsedMs = clock.Now().Sub(t0).Milliseconds()
	if err != nil {
		run.Status, run.Reason = StatusError, ttsReason(err)
		return run
	}
	run.Status = StatusOK
	run.AudioMs = int64(len(res.Audio)) * 8 * 1000 / mp3BitsPerSecond
	for _, v := range res.Visemes {
		run.Visemes = append(run.Visemes, Viseme{OffsetMs: int64(v.OffsetMs), ID: v.ID})
	}
	run.Check = CheckVisemes(run.Visemes, run.AudioMs, mp3Envelope(res.Audio))
	return run
}

func ttsReason(err error) string {
	switch {
	case errors.Is(err, tts.ErrQuota):
		return "quota"
	case errors.Is(err, tts.ErrTimeout):
		return "timeout"
	case errors.Is(err, tts.ErrUnavailable):
		return "unavailable"
	case errors.Is(err, tts.ErrRejected):
		return "rejected"
	}
	return "other"
}

// mp3Envelope decodes MP3 with ffmpeg, when installed, to an RMS envelope of 20 ms frames. nil means the
// correlation is not computed; it is a proxy, not a requirement.
func mp3Envelope(mp3 []byte) []float64 {
	path, err := exec.LookPath("ffmpeg")
	if err != nil {
		return nil
	}
	cmd := exec.Command(path, "-v", "quiet", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", "16000", "pipe:1")
	cmd.Stdin = bytes.NewReader(mp3)
	out, err := cmd.Output()
	if err != nil || len(out) < 640 {
		return nil
	}
	return pcmToAudio(out, 16000).rmsFrames(20)
}
