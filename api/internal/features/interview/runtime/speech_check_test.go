package runtime

import (
	"context"
	"errors"
	"testing"
	"time"
)

// blockingTranscriber waits for its context, so a short timeout makes it fail the way a hung provider does.
type blockingTranscriber struct{}

func (blockingTranscriber) Transcribe(ctx context.Context, _ Audio) (Transcript, error) {
	<-ctx.Done()
	return Transcript{}, ctx.Err()
}

func TestSpeechCheckerOK(t *testing.T) {
	fake := NewFakeTranscriber()
	got, err := NewSpeechChecker(fake, time.Second).Check(context.Background(), "audio/webm;codecs=opus", webm("hello"))
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if got.Status != SpeechOK || got.Text != FakeTranscript {
		t.Fatalf("got %+v, want ok with the transcript", got)
	}
	calls := fake.Calls()
	if len(calls) != 1 || calls[0].MimeType != "audio/webm" {
		t.Fatalf("transcriber got %+v, want one call with the normalized type", calls)
	}
}

func TestSpeechCheckerNoSpeech(t *testing.T) {
	fake := NewFakeTranscriber()
	fake.SetText("")
	got, err := NewSpeechChecker(fake, time.Second).Check(context.Background(), "audio/webm", webm("silence"))
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if got.Status != SpeechNoSpeech || got.Text != "" {
		t.Fatalf("got %+v, want no_speech without text", got)
	}
}

func TestSpeechCheckerRejectsBadAudio(t *testing.T) {
	unsupported := NewFakeTranscriber()
	unsupported.SetError(ErrUnsupportedAudio)
	for name, tc := range map[string]struct {
		checker *SpeechChecker
		mime    string
		data    []byte
	}{
		"empty data":             {NewSpeechChecker(NewFakeTranscriber(), time.Second), "audio/webm", nil},
		"not audio":              {NewSpeechChecker(NewFakeTranscriber(), time.Second), "text/plain", webm("x")},
		"garbage in a webm":      {NewSpeechChecker(NewFakeTranscriber(), time.Second), "audio/webm", []byte("not a recording")},
		"undecodable by the stt": {NewSpeechChecker(unsupported, time.Second), "audio/webm", webm("x")},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := tc.checker.Check(context.Background(), tc.mime, tc.data)
			if !errors.Is(err, ErrSpeechAudio) {
				t.Fatalf("err = %v, want ErrSpeechAudio", err)
			}
			if got.Text != "" {
				t.Fatalf("text %q returned with an error", got.Text)
			}
		})
	}
}

func TestSpeechCheckerUnavailable(t *testing.T) {
	broken := NewFakeTranscriber()
	broken.SetError(errors.New("boom"))
	for name, checker := range map[string]*SpeechChecker{
		"provider error": NewSpeechChecker(broken, time.Second),
		"provider hangs": NewSpeechChecker(blockingTranscriber{}, 20*time.Millisecond),
	} {
		t.Run(name, func(t *testing.T) {
			got, err := checker.Check(context.Background(), "audio/webm", webm("x"))
			if err != nil {
				t.Fatalf("Check: %v", err)
			}
			if got.Status != SpeechUnavailable || got.Text != "" {
				t.Fatalf("got %+v, want unavailable without text", got)
			}
		})
	}
}
