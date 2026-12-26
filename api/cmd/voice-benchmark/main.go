// voice-benchmark measures Azure Fast Transcription, streaming STT and Voice Live on the same clips
// (KAN-417). It never touches the interview runtime. Without -live it makes no provider call.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
	sttazure "github.com/cog-forge/rolecue/api/internal/pkg/stt/azure"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
	ttsazure "github.com/cog-forge/rolecue/api/internal/pkg/tts/azure"
	ttssdk "github.com/cog-forge/rolecue/api/internal/pkg/tts/sdk"
	vb "github.com/cog-forge/rolecue/api/internal/pkg/voicebench"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

type options struct {
	phase, cache, selection, evidence, capture, out, runID, model, voice string
	live                                                                 bool
	fastInterval                                                         time.Duration
	caps                                                                 vb.Caps
}

func run(ctx context.Context, args []string) error {
	var o options
	f := flag.NewFlagSet("voice-benchmark", flag.ContinueOnError)
	f.StringVar(&o.phase, "phase", "", "probe, 1, 2 or report; empty prints the dry-run plan")
	f.BoolVar(&o.live, "live", false, "make provider calls (needs the three caps)")
	home, _ := os.UserHomeDir()
	f.StringVar(&o.cache, "cache", filepath.Join(home, ".cache", "kan417-dev", "voice"), "private directory for downloaded clips and synthesized inputs, outside the repository")
	f.StringVar(&o.selection, "selection", "../docs/benchmarks/stt/l2-arctic-selection.csv", "KAN-390 clip selection")
	f.StringVar(&o.evidence, "evidence-manifest", "../docs/benchmarks/stt/2026-12-11-koreacentral-combined/manifest.csv", "KAN-390 manifest with the source checksums")
	f.StringVar(&o.capture, "capture", "", "private JSON-lines capture of the run")
	f.StringVar(&o.out, "out", "", "evidence directory for -phase report")
	f.StringVar(&o.runID, "run-id", "", "run id, for example 2026-12-14-japaneast-01")
	f.StringVar(&o.model, "vl-model", "", "Voice Live model; empty lets -phase probe choose")
	f.StringVar(&o.voice, "vl-voice", "en-US-AvaNeural", "Voice Live Azure standard voice")
	f.DurationVar(&o.fastInterval, "fast-interval", 4*time.Second, "minimum spacing between Fast Transcription requests")
	f.IntVar(&o.caps.AudioSeconds, "max-audio-seconds", 0, "approved cap of audio sent")
	f.IntVar(&o.caps.Sessions, "max-sessions", 0, "approved cap of provider calls")
	f.Float64Var(&o.caps.USD, "max-usd", 0, "approved cap of estimated spend, USD")
	if err := f.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return nil
		}
		return err
	}
	if f.NArg() != 0 {
		return errors.New("unexpected arguments")
	}
	if o.phase == "report" {
		return report(o)
	}
	if !o.live {
		return dryRun(ctx, o)
	}
	return live(ctx, o)
}

func readFile(path string) (string, error) {
	b, err := os.ReadFile(path)
	return string(b), err
}

func corpus(ctx context.Context, o options) (vb.Corpus, error) {
	sel, err := readFile(o.selection)
	if err != nil {
		return vb.Corpus{}, err
	}
	ev, err := readFile(o.evidence)
	if err != nil {
		return vb.Corpus{}, err
	}
	return vb.BuildCorpus(ctx, filepath.Join(o.cache, "corpus"), sel, ev, vb.HTTPFetcher(vb.Mirror))
}

func report(o options) error {
	if o.capture == "" || o.out == "" {
		return errors.New("-phase report needs -capture and -out")
	}
	d, err := vb.ReadCapture(o.capture)
	if err != nil {
		return err
	}
	if err := vb.WriteEvidence(o.out, d); err != nil {
		return err
	}
	fmt.Printf("wrote the evidence of %d runs and %d speech runs to %s\n", len(d.Runs), len(d.TTS), o.out)
	return nil
}

func dryRun(ctx context.Context, o options) error {
	c, err := corpus(ctx, o)
	if err != nil {
		return err
	}
	lines := vb.Plan(c, &vb.FastArm{}, &vb.StreamArm{CommitAtEOS: true}, &vb.StreamArm{}, &vb.VoiceLiveArm{})
	fmt.Printf("%d short clips and %d long answers loaded from %s\n\n", len(c.S2), len(c.Long), filepath.Join(o.cache, "corpus"))
	fmt.Printf("%-4s %-18s %5s %9s %9s\n", "arm", "scenario", "runs", "seconds", "usd")
	for _, l := range lines {
		mark := ""
		if l.Estimated {
			mark = " (estimate)"
		}
		fmt.Printf("%-4s %-18s %5d %9.1f %9.4f%s\n", l.Arm, l.Scenario, l.Runs, l.Seconds, l.USD, mark)
	}
	runs, secs, usd := vb.PlanTotals(lines)
	fmt.Printf("\ntotal: %d calls, %.1f min of audio, estimated US$%.3f at list price (%s)\n", runs, secs/60, usd, vb.PriceDate)
	fmt.Println("no provider call was made; add -live with -max-audio-seconds, -max-sessions and -max-usd after approval")
	return nil
}

type env struct {
	speechKey, region, foundryEndpoint, foundryKey string
}

func loadEnv() (env, error) {
	e := env{os.Getenv("AZURE_SPEECH_KEY"), os.Getenv("AZURE_SPEECH_REGION"), os.Getenv("AZURE_FOUNDRY_ENDPOINT"), os.Getenv("AZURE_FOUNDRY_API_KEY")}
	var missing []string
	for name, v := range map[string]string{"AZURE_SPEECH_KEY": e.speechKey, "AZURE_SPEECH_REGION": e.region, "AZURE_FOUNDRY_ENDPOINT": e.foundryEndpoint, "AZURE_FOUNDRY_API_KEY": e.foundryKey} {
		if v == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		return e, fmt.Errorf("missing environment: %s (load the .env first)", strings.Join(missing, ", "))
	}
	return e, nil
}

func gitSHA() string {
	out, err := exec.Command("git", "rev-parse", "--short", "HEAD").Output()
	if err != nil {
		return "unknown"
	}
	return strings.TrimSpace(string(out))
}

func runtimeTTSPath() string {
	b, err := os.ReadFile("Dockerfile")
	if err != nil {
		return "unknown"
	}
	if strings.Contains(string(b), "azure_sdk") {
		return "sdk"
	}
	return "rest"
}

func live(ctx context.Context, o options) error {
	if o.capture == "" || o.runID == "" {
		return errors.New("-live needs -capture and -run-id")
	}
	tally, err := vb.NewTally(o.caps)
	if err != nil {
		return err
	}
	e, err := loadEnv()
	if err != nil {
		return err
	}
	capture, err := vb.OpenCapture(o.capture)
	if err != nil {
		return err
	}
	defer func() { _ = capture.Close() }()
	host := ""
	if u, err := url.Parse(e.foundryEndpoint); err == nil {
		host = u.Host
	}
	meta := vb.Meta{RunID: o.runID, Date: time.Now().Format("2006-01-02"), GitSHA: gitSHA(), SpeechRegion: e.region, FoundryHost: "(resource in the Foundry endpoint)",
		STTAPIVersion: sttazure.APIVersion, VoiceLiveAPIVersion: vb.VoiceLiveAPIVersion, VoiceLiveModel: o.model, VoiceLiveVoice: o.voice,
		TTSVoice: vb.InterviewVoice, TTSPathInRuntime: runtimeTTSPath(), Caps: o.caps, PriceDate: vb.PriceDate, PriceSource: vb.PriceSource}
	_, errSDK := ttssdk.New(ttssdk.Config{Key: "x", Region: "koreacentral", Timeout: time.Second})
	meta.SDKBuilt = !errors.Is(errSDK, ttssdk.ErrNotBuilt)

	if o.phase == "probe" {
		return probe(ctx, o, e, host, &meta, capture)
	}
	if o.phase != "1" && o.phase != "1b" && o.phase != "2" && o.phase != "2b" && o.phase != "3" {
		return errors.New("-phase must be probe, 1, 1b, 2 or report")
	}
	if o.model == "" {
		return errors.New("pass -vl-model (the model chosen by -phase probe)")
	}
	meta.VoiceLiveTier = vb.TierOf(o.model)
	meta.RTTSpeechMs = vb.RTT(ctx, e.region+".tts.speech.microsoft.com", 3)
	meta.RTTFoundryMs = vb.RTT(ctx, host, 3)
	c, err := corpus(ctx, o)
	if err != nil {
		return err
	}
	b, err := newBench(o, e, tally, capture, meta)
	if err != nil {
		return err
	}
	var perr error
	switch o.phase {
	case "1":
		perr = b.Phase1(ctx, c)
	case "1b":
		perr = b.Phase1b(ctx, c)
	case "3":
		perr = b.Phase3(ctx, c)
	case "2b":
		perr = b.Phase2b(ctx, c, "the first attempt stopped reading at the first response.done, before the answer had ended")
	default:
		perr = b.Phase2(ctx, c)
	}
	for _, s := range tally.Entries() {
		_ = capture.Write(vb.KindSpend, s)
	}
	_ = capture.Write(vb.KindMeta, meta)
	audio, chars, sessions, usd := tally.Totals()
	fmt.Printf("spent: %.0f s of audio, %d TTS characters, %d calls, estimated US$%.3f\n", audio, chars, sessions, usd)
	return perr
}

func newBench(o options, e env, tally *vb.Tally, capture *vb.Capture, meta vb.Meta) (*vb.Bench, error) {
	// One attempt: a retry would be measured as latency.
	sttClient, err := sttazure.New(sttazure.Config{Key: e.speechKey, Region: e.region, Timeout: 30 * time.Second}, sttazure.WithRetries(0))
	if err != nil {
		return nil, err
	}
	var transcriber stt.Transcriber = sttClient
	vlURL, err := vb.VoiceLiveURL(e.foundryEndpoint, o.model)
	if err != nil {
		return nil, err
	}
	instructions := "You are a brief interviewer. When the candidate has finished, reply with exactly one short sentence: \"Thank you, let's move on to the next question.\" Say nothing else."
	vlCfg := vb.VLConfig{URL: vlURL, Key: e.foundryKey, Model: o.model, Voice: o.voice, Instructions: instructions, Reply: true, Tier: vb.TierOf(o.model)}
	silent := vlCfg
	silent.Reply = false
	opener := vb.NewSDKOpener(e.speechKey, e.region, 0)
	speakCfg := vlCfg
	speakCfg.Reply = false
	clock := vb.RealClock()
	synths := map[string]tts.Synthesizer{}
	if rest, err := ttsazure.New(ttsazure.Config{Key: e.speechKey, Region: e.region, Timeout: 30 * time.Second}); err == nil {
		synths["rest"] = rest
	}
	if sdk, err := ttssdk.New(ttssdk.Config{Key: e.speechKey, Region: e.region, Timeout: 30 * time.Second}); err == nil {
		synths["sdk"] = sdk
	}
	tuned := silent
	tuned.SilenceMs, tuned.RemoveFiller = 1800, true
	return &vb.Bench{
		Fast:          &vb.FastArm{STT: transcriber},
		FastResampled: &vb.FastArm{STT: transcriber, Label: "a-16k", Resample: 16000},
		VLTuned:       &vb.VoiceLiveArm{Label: "b-tuned", Cfg: tuned, Clock: clock},
		Commit:        &vb.StreamArm{Open: opener, CommitAtEOS: true, Clock: clock},
		Free:          &vb.StreamArm{Open: opener, Clock: clock},
		VL:            &vb.VoiceLiveArm{Cfg: vlCfg, Clock: clock},
		VLSilent:      &vb.VoiceLiveArm{Cfg: silent, Clock: clock},
		Speaker:       &vb.VoiceLiveArm{Cfg: speakCfg, Clock: clock},
		TTS:           synths,
		Synth:         &vb.PCMSynth{Key: e.speechKey, Region: e.region},
		Runner:        vb.NewRunner(tally, map[string]time.Duration{"a": o.fastInterval, "a-16k": o.fastInterval}),
		Cap:           capture, Clock: clock, CacheDir: o.cache,
		Logf: func(format string, args ...any) { fmt.Printf(format+"\n", args...) },
	}, nil
}

func probe(ctx context.Context, o options, e env, host string, meta *vb.Meta, capture *vb.Capture) error {
	meta.RTTSpeechMs = vb.RTT(ctx, e.region+".tts.speech.microsoft.com", 5)
	meta.RTTFoundryMs = vb.RTT(ctx, host, 5)
	probes := []vb.Probe{
		{Name: "round trip (TLS handshake)", OK: meta.RTTSpeechMs >= 0 && meta.RTTFoundryMs >= 0, Detail: fmt.Sprintf("Speech %s endpoint %d ms, Foundry endpoint %d ms", e.region, meta.RTTSpeechMs, meta.RTTFoundryMs)},
		{Name: "Speech SDK build", OK: meta.SDKBuilt, Detail: fmt.Sprintf("built with azure_sdk: %v; the production Dockerfile builds the `%s` TTS path", meta.SDKBuilt, meta.TTSPathInRuntime)},
	}
	models := []string{"gpt-4o-mini", "gpt-4.1-mini", "gpt-realtime-2.1-mini", "gpt-4.1-nano"}
	if o.model != "" {
		models = []string{o.model}
	}
	chosen, vp := vb.ProbeVoiceLive(ctx, e.foundryEndpoint, e.foundryKey, o.voice, models)
	probes = append(probes, vp...)
	meta.VoiceLiveModel, meta.VoiceLiveTier = chosen, vb.TierOf(chosen)
	for _, p := range probes {
		_ = capture.Write(vb.KindProbe, p)
		status := "ok    "
		if !p.OK {
			status = "FAILED"
		}
		fmt.Printf("%s %s: %s\n", status, p.Name, p.Detail)
	}
	_ = capture.Write(vb.KindMeta, *meta)
	if chosen == "" {
		return errors.New("voice Live is not usable with any candidate model on this resource; stop and ask before spending elsewhere")
	}
	fmt.Printf("\nVoice Live model for the run: %s (price tier %s)\n", chosen, vb.TierOf(chosen))
	return nil
}
