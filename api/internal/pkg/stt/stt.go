// Package stt defines the provider-neutral boundary for complete answer recordings.
package stt

import (
	"context"
	"errors"
	"time"
)

type Audio struct {
	Data     []byte
	MimeType string
}

type Transcript struct {
	Text       string
	Duration   time.Duration
	Confidence *float64 // nil when the provider did not supply a usable score; zero is a score.
}

// BelowConfidence applies the same strict threshold in the interview and the benchmark.
func BelowConfidence(score *float64, threshold float64) bool {
	return threshold > 0 && score != nil && *score >= 0 && *score < threshold
}

type Transcriber interface {
	Transcribe(context.Context, Audio) (Transcript, error)
}

var (
	ErrNoSpeech         = errors.New("stt: no speech")
	ErrUnsupportedAudio = errors.New("stt: unsupported audio")
	ErrUnavailable      = errors.New("stt: provider unavailable")
)
