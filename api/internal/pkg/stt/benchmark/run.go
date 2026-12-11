package benchmark

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
)

const (
	OK       = "ok"
	NoSpeech = "no_speech"
	Failed   = "failed"
	NotRun   = "not_run"
	schema   = 1
)

type Metadata struct {
	MeasuredAt  time.Time `json:"measured_at"`
	Region      string    `json:"region"`
	Locale      string    `json:"locale"`
	APIVersion  string    `json:"api_version"`
	Revision    string    `json:"revision"`
	Dirty       bool      `json:"dirty"`
	Timeout     string    `json:"timeout"`
	MinInterval string    `json:"min_request_interval,omitempty"`
}

// Capture is a local, transcript-bearing intermediate. Publish the generated CSVs and report instead.
type Capture struct {
	Version int      `json:"version"`
	Meta    Metadata `json:"metadata"`
	Rows    []Result `json:"clips"`
}

type Result struct {
	ID            string   `json:"id"`
	AudioHash     string   `json:"audio_sha256"`
	ReferenceHash string   `json:"reference_sha256"`
	Status        string   `json:"status"`
	Reason        string   `json:"reason,omitempty"`
	Text          string   `json:"text,omitempty"`
	Confidence    *float64 `json:"confidence,omitempty"`
}

// Run makes at most one call per prepared clip. A rate limit leaves the rest unattempted.
func Run(ctx context.Context, corpus Corpus, client stt.Transcriber, reason func(error) string, meta Metadata, interval time.Duration) Capture {
	capture := Capture{Version: schema, Meta: meta, Rows: make([]Result, 0, corpus.Size())}
	limited := false
	var lastRequest time.Time
	for _, item := range corpus.clips {
		result := Result{ID: item.id(), AudioHash: item.audioHash, ReferenceHash: item.referenceHash}
		if limited || !waitForRequest(ctx, lastRequest.Add(interval)) {
			result.Status = NotRun
		} else {
			lastRequest = time.Now()
			transcript, err := client.Transcribe(ctx, stt.Audio{Data: item.audio, MimeType: "audio/wav"})
			switch {
			case errors.Is(err, stt.ErrNoSpeech), err == nil && transcript.Text == "":
				result.Status = NoSpeech
			case err != nil:
				result.Status, result.Reason = Failed, reason(err)
				limited = result.Reason == "rate_limited"
			default:
				result.Status, result.Text, result.Confidence = OK, transcript.Text, transcript.Confidence
			}
		}
		capture.Rows = append(capture.Rows, result)
	}
	return capture
}

func waitForRequest(ctx context.Context, next time.Time) bool {
	if delay := time.Until(next); delay > 0 {
		timer := time.NewTimer(delay)
		defer timer.Stop()
		select {
		case <-timer.C:
		case <-ctx.Done():
		}
	}
	return ctx.Err() == nil
}

func (c Capture) Incomplete() bool {
	for _, result := range c.Rows {
		if result.Status == Failed || result.Status == NotRun {
			return true
		}
	}
	return false
}

type scored struct {
	clip
	Result
	counts               *WordCounts
	wrongTerms           int
	meaningErrorReviewed *bool
}

func (c Capture) score(corpus Corpus, review map[string]bool) ([]scored, error) {
	if c.Version != schema || len(c.Rows) != corpus.Size() {
		return nil, errors.New("capture version or count does not match this manifest")
	}
	rows := make([]scored, 0, corpus.Size())
	matchedReviews := 0
	for i, item := range corpus.clips {
		result := c.Rows[i]
		if result.ID != item.id() || result.AudioHash != item.audioHash || result.ReferenceHash != item.referenceHash {
			return nil, fmt.Errorf("capture inputs changed for %s", item.id())
		}
		row := scored{clip: item, Result: result}
		switch result.Status {
		case OK, NoSpeech:
			hypothesis := words(result.Text)
			if len(hypothesis) > 8000 || result.Status == NoSpeech && result.Text != "" ||
				result.Confidence != nil && (math.IsNaN(*result.Confidence) || *result.Confidence < 0 || *result.Confidence > 1 || result.Status != OK) {
				return nil, fmt.Errorf("invalid transcript or confidence for %s", item.id())
			}
			counts, matches := align(item.reference, hypothesis)
			row.counts = &counts
			row.wrongTerms = termErrors(item.termSpans, matches)
		case Failed, NotRun:
		default:
			return nil, fmt.Errorf("invalid result status for %s", item.id())
		}
		if significant, exists := review[item.id()]; exists {
			if row.counts == nil || row.counts.errors() == 0 {
				return nil, fmt.Errorf("meaning review requires a scored transcript with word errors: %s", item.id())
			}
			row.meaningErrorReviewed = &significant
			matchedReviews++
		}
		rows = append(rows, row)
	}
	if matchedReviews != len(review) {
		return nil, errors.New("meaning review names a clip outside the manifest")
	}
	return rows, nil
}
