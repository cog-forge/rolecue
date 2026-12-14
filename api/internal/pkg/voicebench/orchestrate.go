package voicebench

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

// Corpus is what the live phases measure from the L2-ARCTIC clips.
type Corpus struct {
	S2   []Clip // the 16 short answers
	Long []Clip // the 2 long answers (S3)
}

// PCMSynthesizer makes benchmark inputs from text.
type PCMSynthesizer interface {
	Synthesize(ctx context.Context, voice, text string) (Audio, error)
}

// Speaker is what Voice Live can say (scenario S8).
type Speaker interface {
	Speak(ctx context.Context, text string) Speech
}

// Bench wires the arms, the budget and the capture, and runs the two live phases of the spec.
type Bench struct {
	Fast, Commit, Free, VL, VLSilent Arm
	FastResampled, VLTuned           Arm // controls of Phase 3: the Fast upload at 16 kHz, and Voice Live with the turn-taking levers set
	Speaker                          Speaker
	TTS                              map[string]tts.Synthesizer // "sdk" and "rest", the runtime paths
	Synth                            PCMSynthesizer
	Runner                           *Runner
	Cap                              *Capture
	Clock                            Clock
	CacheDir                         string // synthesized inputs, outside the repository
	Logf                             func(format string, args ...any)

	tech       []Clip
	overBudget bool
}

func (b *Bench) logf(format string, args ...any) {
	if b.Logf != nil {
		b.Logf(format, args...)
	}
}

func (b *Bench) do(ctx context.Context, arm Arm, in Input) Run {
	run := b.Runner.Do(ctx, arm, in)
	if run.Reason == "budget" {
		b.overBudget = true
	}
	_ = b.Cap.Write(KindRun, run)
	final, _ := run.Marks.FinalAfterEOS()
	b.logf("%-3s %-2s %-28s %-10s %-12s final+%dms", run.Arm, run.Scenario, run.ClipID, run.Status, run.Reason, final)
	return run
}

// synth makes (or loads) a synthetic input and charges the characters. The cache keeps one audio per
// text, so every arm hears identical clips and a second invocation costs nothing.
func (b *Bench) synth(ctx context.Context, voice, text string) (Audio, error) {
	sum := sha256.Sum256([]byte(voice + "|" + text))
	path := filepath.Join(b.CacheDir, "synth", hex.EncodeToString(sum[:8])+".wav")
	if raw, err := os.ReadFile(path); err == nil {
		return ReadWAV(raw)
	}
	usd, _ := CallUSD("tts", 0, len(text))
	if err := b.Runner.Tally.Charge(Charge{Label: "synth " + voice, Characters: len(text), USD: usd}); err != nil {
		b.overBudget = true
		return Audio{}, err
	}
	a, err := b.Synth.Synthesize(ctx, voice, text)
	if err != nil {
		return Audio{}, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err == nil {
		_ = os.WriteFile(path, a.WAV(), 0o600)
	}
	return a, nil
}

// Phase1 measures arms A and A1 (S1 to S4) and the runtime TTS paths (S8).
func (b *Bench) Phase1(ctx context.Context, c Corpus) error {
	b.latency(ctx, []Arm{b.Fast, b.Commit}, c)
	if err := b.techClips(ctx); err != nil {
		return b.finish(err)
	}
	for _, arm := range []Arm{b.Fast, b.Commit} {
		for _, t := range b.tech {
			b.do(ctx, arm, Input{Clip: t, Scenario: "S4"})
		}
	}
	b.runtimeTTS(ctx)
	return b.finish(nil)
}

// Phase1b repeats the long answers on arm A, which the free-tier rate limit can refuse after a burst of short
// requests. Failed first attempts stay in the capture as failures; they are never replaced.
func (b *Bench) Phase1b(ctx context.Context, c Corpus) error {
	for _, clip := range c.Long {
		b.do(ctx, b.Fast, Input{Clip: with(clip, "S3"), Scenario: "S3", Repeat: 2})
	}
	return b.finish(nil)
}

// Phase3 runs the two controls the first results asked for. FastResampled sends the Vietnamese-group clips to Fast
// Transcription at the 16 kHz the streaming arms get, to tell a resampling effect from a model effect. VLTuned
// runs Voice Live with the filler-word filter on and a longer silence before the turn ends, on the "yeah" clip and
// the pause clips, to see whether the documented levers fix the defaults' false interruptions.
func (b *Bench) Phase3(ctx context.Context, c Corpus) error {
	for _, clip := range c.S2 {
		if clip.Group == "vi" {
			b.do(ctx, b.FastResampled, Input{Clip: with(clip, "S2"), Scenario: "S2", Repeat: 1})
		}
	}
	avatar, err := b.synth(ctx, AvatarVoice, Questions[0])
	if err != nil {
		return b.finish(err)
	}
	yeah, err := b.synth(ctx, CandidateVoice, "Yeah.")
	if err != nil {
		return b.finish(err)
	}
	for _, clip := range DistractorClips(avatar, yeah) {
		if clip.ID == "distractor/yeah" {
			b.do(ctx, b.VLTuned, Input{Clip: clip, Scenario: "S6"})
		}
	}
	for _, p := range []struct {
		id string
		ms int64
	}{{"PNV/arctic_a0452", 1500}, {"THV/arctic_a0452", 1500}, {"HQTV/arctic_a0452", 3000}} {
		if clip, ok := find(c.S2, p.id); ok {
			b.do(ctx, b.VLTuned, Input{Clip: PauseClip(clip, p.ms), Scenario: "S7"})
		}
	}
	return b.finish(nil)
}

// Phase2b repeats Voice Live on S2 to S4 after a harness fix. The earlier runs of those scenarios are discarded in the
// capture, with the reason; what they cost stays in the spend records.
func (b *Bench) Phase2b(ctx context.Context, c Corpus, reason string) error {
	for _, sc := range []string{"S2", "S3", "S4"} {
		_ = b.Cap.Write(KindDiscard, Discard{Arm: "b", Scenario: sc, Reason: reason})
	}
	b.latency(ctx, []Arm{b.VL}, c)
	if err := b.techClips(ctx); err != nil {
		return b.finish(err)
	}
	for _, t := range b.tech {
		b.do(ctx, b.VL, Input{Clip: t, Scenario: "S4"})
	}
	return b.finish(nil)
}

// Phase2 measures Voice Live (S2 to S4, S8) and the turn-taking scenarios on A1 and B (S5 to S7).
func (b *Bench) Phase2(ctx context.Context, c Corpus) error {
	b.latency(ctx, []Arm{b.VL}, c)
	if err := b.techClips(ctx); err != nil {
		return b.finish(err)
	}
	for _, t := range b.tech {
		b.do(ctx, b.VL, Input{Clip: t, Scenario: "S4"})
	}
	if err := b.turnTaking(ctx, c); err != nil {
		return b.finish(err)
	}
	b.voiceLiveSpeech(ctx)
	return b.finish(nil)
}

func (b *Bench) finish(err error) error {
	if err == nil && b.overBudget {
		return ErrOverBudget
	}
	return err
}

func (b *Bench) latency(ctx context.Context, arms []Arm, c Corpus) {
	for _, arm := range arms {
		for _, clip := range c.S2 {
			b.do(ctx, arm, Input{Clip: with(clip, "S2"), Scenario: "S2", Repeat: 1})
		}
		for _, clip := range c.Long {
			b.do(ctx, arm, Input{Clip: with(clip, "S3"), Scenario: "S3", Repeat: 1})
		}
	}
}

func with(c Clip, scenario string) Clip { c.Scenario = scenario; return c }

func (b *Bench) techClips(ctx context.Context) error {
	if len(b.tech) > 0 {
		return nil
	}
	for i, s := range TechScripts {
		a, err := b.synth(ctx, TechVoice, s.Text)
		if err != nil {
			return fmt.Errorf("technical script %d: %w", i+1, err)
		}
		b.tech = append(b.tech, TechClip(i, a))
	}
	return nil
}

// Voices of the synthetic inputs.
const (
	TechVoice      = "en-IN-NeerjaNeural" // accent proxy for the technical scripts
	AvatarVoice    = "en-US-AvaNeural"
	CandidateVoice = "en-US-GuyNeural" // says "yeah"
)

func (b *Bench) turnTaking(ctx context.Context, c Corpus) error {
	avatar, err := b.synth(ctx, AvatarVoice, Questions[0])
	if err != nil {
		return err
	}
	yeah, err := b.synth(ctx, CandidateVoice, "Yeah.")
	if err != nil {
		return err
	}
	var s5, s7 []Clip
	for _, id := range []string{"HQTV/arctic_a0005", "PNV/arctic_a0452", "BWC/arctic_a0005"} {
		if clip, ok := find(c.S2, id); ok {
			s5 = append(s5, OverlapClip(avatar, clip, 3000, -20))
		}
	}
	for _, p := range []struct {
		id string
		ms int64
	}{{"PNV/arctic_a0452", 1500}, {"THV/arctic_a0452", 1500}, {"HQTV/arctic_a0452", 3000}} {
		if clip, ok := find(c.S2, p.id); ok {
			s7 = append(s7, PauseClip(clip, p.ms))
		}
	}
	for _, arm := range []Arm{b.Free, b.VLSilent} {
		for _, clip := range s5 {
			b.do(ctx, arm, Input{Clip: clip, Scenario: "S5", OnsetMs: clip.StartMs})
		}
		for _, clip := range DistractorClips(avatar, yeah) {
			b.do(ctx, arm, Input{Clip: clip, Scenario: "S6"})
		}
		for _, clip := range s7 {
			b.do(ctx, arm, Input{Clip: clip, Scenario: "S7"})
		}
	}
	return nil
}

func find(clips []Clip, id string) (Clip, bool) {
	for _, c := range clips {
		if c.ID == id {
			return c, true
		}
	}
	return Clip{}, false
}

// runtimeTTS is S8 on the paths the interview runtime can run.
func (b *Bench) runtimeTTS(ctx context.Context) {
	for _, path := range []string{"sdk", "rest"} {
		synth, ok := b.TTS[path]
		if !ok {
			_ = b.Cap.Write(KindTTS, TTSRun{Path: path, Status: StatusError, Reason: "not_built"})
			continue
		}
		for i, q := range Questions {
			usd, _ := CallUSD("tts", 0, len(q))
			if err := b.Runner.Tally.Charge(Charge{Label: "tts " + path, Characters: len(q), USD: usd}); err != nil {
				b.overBudget = true
				return
			}
			run := RunTTS(ctx, synth, path, i+1, q, InterviewVoice, b.Clock)
			_ = b.Cap.Write(KindTTS, run)
			b.logf("tts %-4s q%d %-8s %dms visemes=%d", path, i+1, run.Status, run.ElapsedMs, run.Check.Count)
			if run.Reason == "quota" {
				return
			}
		}
	}
}

func (b *Bench) voiceLiveSpeech(ctx context.Context) {
	if b.Speaker == nil {
		return
	}
	for i, q := range Questions {
		usd, _ := CallUSD("voicelive", 15, 0)
		if err := b.Runner.Tally.Charge(Charge{Label: "voicelive speak", AudioSeconds: 15, USD: usd}); err != nil {
			b.overBudget = true
			return
		}
		sp := b.Speaker.Speak(ctx, q)
		run := TTSRun{Path: "voicelive", Question: i + 1, Chars: len(q), FirstMs: sp.FirstAudioMs, AudioMs: sp.AudioMs,
			Visemes: sp.Visemes, Status: sp.Status, Reason: sp.Reason, AudioOutTk: sp.AudioOutTok}
		if sp.Status == StatusOK {
			run.Check = CheckVisemes(sp.Visemes, sp.AudioMs, sp.PCM.Resample(16000).rmsFrames(20))
		}
		_ = b.Cap.Write(KindTTS, run)
		b.logf("tts voicelive q%d %-8s first=%dms visemes=%d", i+1, run.Status, run.FirstMs, run.Check.Count)
		if sp.Reason == "quota" {
			return
		}
	}
}

// ErrNoCorpus is returned when a phase has nothing to measure.
var ErrNoCorpus = errors.New("voicebench: no clips to measure")
