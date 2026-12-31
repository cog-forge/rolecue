package runtime

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

// SpeechStatus is the outcome of a preflight speech check.
type SpeechStatus string

const (
	// SpeechOK means the recording was transcribed; SpeechResult.Text holds the words.
	SpeechOK SpeechStatus = "ok"
	// SpeechNoSpeech means the recording held no recognizable speech.
	SpeechNoSpeech SpeechStatus = "no_speech"
	// SpeechUnavailable means the speech service failed or timed out; the Candidate may try again.
	SpeechUnavailable SpeechStatus = "unavailable"
)

// ErrSpeechAudio means the recording itself is unusable: empty, an unaccepted type, a body that does not match
// its container, or audio the transcriber cannot decode. It is the caller's mistake, not an outage.
var ErrSpeechAudio = errors.New("speech check: unsupported audio")

// maxSpeechCheckTimeout bounds one check. Someone is watching "Checking..." and can simply try again, so it
// does not wait out a busy provider the way a live answer does.
const maxSpeechCheckTimeout = 10 * time.Second

// SpeechResult is what a speech check reports. Text is set only for SpeechOK.
type SpeechResult struct {
	Status SpeechStatus
	Text   string
}

// SpeechChecker runs one short recording through the same Transcriber the live interview uses, so the
// preflight "speak and see it" check exercises the real engine. It keeps no state, stores nothing and
// never logs the audio or the transcript.
type SpeechChecker struct {
	transcriber Transcriber
	timeout     time.Duration
}

// NewSpeechChecker returns a checker over t. The timeout is at most 10 seconds.
func NewSpeechChecker(t Transcriber, timeout time.Duration) *SpeechChecker {
	if timeout <= 0 || timeout > maxSpeechCheckTimeout {
		timeout = maxSpeechCheckTimeout
	}
	return &SpeechChecker{transcriber: t, timeout: timeout}
}

// Check transcribes data recorded as mimeType. Unusable audio returns ErrSpeechAudio; silence and provider
// failures are results, not errors, so the page can show a message and offer a retry.
func (c *SpeechChecker) Check(ctx context.Context, mimeType string, data []byte) (SpeechResult, error) {
	mediaType, ok := normalizeAudioType(mimeType)
	if !ok || len(data) == 0 || !matchesContainer(mediaType, data) {
		return SpeechResult{}, ErrSpeechAudio
	}
	ctx, cancel := context.WithTimeout(aiusage.WithTask(ctx, "stt_speech_check"), c.timeout)
	defer cancel()
	transcript, err := c.transcriber.Transcribe(ctx, Audio{Data: data, MimeType: mediaType})
	switch {
	case errors.Is(err, ErrNoSpeech):
		return SpeechResult{Status: SpeechNoSpeech}, nil
	case errors.Is(err, ErrUnsupportedAudio):
		return SpeechResult{}, ErrSpeechAudio
	case err != nil:
		return SpeechResult{Status: SpeechUnavailable}, nil
	case transcript.Text == "":
		return SpeechResult{Status: SpeechNoSpeech}, nil
	}
	return SpeechResult{Status: SpeechOK, Text: transcript.Text}, nil
}
