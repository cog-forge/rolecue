// stt-benchmark measures a local corpus with Azure only in explicit live mode.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"syscall"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt/azure"
	"github.com/cog-forge/rolecue/api/internal/pkg/stt/benchmark"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("stt-benchmark", flag.ContinueOnError)
	root := flags.String("corpus", "", "local root of the extracted L2-ARCTIC corpus")
	manifest := flags.String("manifest", "", "CSV of selected source clips")
	output := flags.String("out", "", "new evidence directory")
	capturePath := flags.String("capture", "", "private local JSON capture, written in live mode or read in replay mode")
	reviewPath := flags.String("review", "", "optional CSV of manually reviewed meaning errors, for replay")
	live := flags.Bool("live", false, "make Azure requests after obtaining quota approval")
	replay := flags.Bool("replay", false, "rebuild the report from the local capture without Azure calls")
	dry := flags.Bool("dry-run", false, "validate inputs and print request and audio bounds, the default mode")
	maxRequests := flags.Int("max-requests", 0, "approved maximum number of transcription attempts for this live run")
	maxSeconds := flags.Int("max-audio-seconds", 0, "approved maximum input seconds for this live run")
	timeout := flags.Duration("timeout", 30*time.Second, "timeout for each Azure request")
	interval := flags.Duration("min-request-interval", 4*time.Second, "minimum time between Azure request starts")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return nil
		}
		return err
	}
	if flags.NArg() != 0 || *root == "" || *manifest == "" {
		return errors.New("provide -corpus and -manifest; use -help for the available modes")
	}
	if (*live && *replay) || (*dry && (*live || *replay)) {
		return errors.New("pick one mode: -dry-run, -live or -replay")
	}
	if (*live || *replay) && (*output == "" || *capturePath == "") {
		return errors.New("-live and -replay require -out and -capture")
	}
	if *interval < 0 {
		return errors.New("-min-request-interval must be nonnegative")
	}
	if *reviewPath != "" && !*replay {
		return errors.New("-review is available in -replay mode")
	}
	file, err := os.Open(*manifest)
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	corpus, err := benchmark.LoadCorpus(*root, file)
	if err != nil {
		return err
	}
	fmt.Printf("Verified %d transcription inputs, %.3f audio seconds.\n", corpus.Size(), corpus.Duration().Seconds())
	if !*live && !*replay {
		return nil
	}
	if *live && (*maxRequests < corpus.Size() || *maxSeconds <= 0 || float64(*maxSeconds) < corpus.Duration().Seconds()) {
		return errors.New("live run exceeds the explicit -max-requests or -max-audio-seconds cap")
	}
	if err := os.MkdirAll(filepath.Dir(*output), 0o755); err != nil {
		return err
	}
	if err := os.Mkdir(*output, 0o755); err != nil {
		return fmt.Errorf("reserve new evidence directory: %w", err)
	}
	complete := false
	defer func() {
		if !complete {
			_ = os.Remove(*output)
		}
	}()

	var capture benchmark.Capture
	var review map[string]bool
	if *live {
		capture, err = measure(ctx, corpus, *capturePath, *timeout, *interval)
	} else {
		capture, review, err = readCapture(*capturePath, *reviewPath)
	}
	if err != nil {
		return err
	}
	artifacts, err := benchmark.Evidence(corpus, capture, review)
	if err != nil {
		return err
	}
	for _, name := range []string{"manifest.csv", "clips.csv", "report.md"} {
		if err := os.WriteFile(filepath.Join(*output, name), []byte(artifacts[name]), 0o644); err != nil {
			return err
		}
	}
	complete = true
	fmt.Printf("Evidence written to %s\n", *output)
	if capture.Incomplete() {
		return errors.New("benchmark run is incomplete; see report.md for provider failures and skipped clips")
	}
	return nil
}

func measure(ctx context.Context, corpus benchmark.Corpus, path string, timeout, interval time.Duration) (benchmark.Capture, error) {
	region := os.Getenv("AZURE_SPEECH_REGION")
	client, err := azure.New(azure.Config{Key: os.Getenv("AZURE_SPEECH_KEY"), Region: region, Timeout: timeout})
	if err != nil {
		return benchmark.Capture{}, err
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return benchmark.Capture{}, fmt.Errorf("reserve private capture: %w", err)
	}
	meta := benchmark.Metadata{MeasuredAt: time.Now().UTC(), Region: region, Locale: azure.Locale, APIVersion: azure.APIVersion, Timeout: timeout.String(), MinInterval: interval.String(), Revision: "unknown"}
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, setting := range info.Settings {
			switch setting.Key {
			case "vcs.revision":
				meta.Revision = setting.Value
			case "vcs.modified":
				meta.Dirty = setting.Value == "true"
			}
		}
	}
	capture := benchmark.Run(ctx, corpus, client, azure.FailureReason, meta, interval)
	if err := errors.Join(json.NewEncoder(file).Encode(capture), file.Close()); err != nil {
		return benchmark.Capture{}, fmt.Errorf("save private capture: %w", err)
	}
	return capture, nil
}

func readCapture(path, reviewPath string) (benchmark.Capture, map[string]bool, error) {
	var capture benchmark.Capture
	file, err := os.Open(path)
	if err != nil {
		return capture, nil, err
	}
	defer func() { _ = file.Close() }()
	if err := json.NewDecoder(file).Decode(&capture); err != nil {
		return capture, nil, fmt.Errorf("decode private capture: %w", err)
	}
	if reviewPath == "" {
		return capture, nil, nil
	}
	reviewFile, err := os.Open(reviewPath)
	if err != nil {
		return capture, nil, err
	}
	defer func() { _ = reviewFile.Close() }()
	review, err := benchmark.ReadReview(reviewFile)
	return capture, review, err
}
