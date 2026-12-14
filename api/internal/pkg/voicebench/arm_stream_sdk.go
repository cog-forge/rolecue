//go:build azure_sdk

package voicebench

import (
	"context"
	"fmt"

	"github.com/Microsoft/cognitive-services-speech-sdk-go/audio"
	"github.com/Microsoft/cognitive-services-speech-sdk-go/common"
	"github.com/Microsoft/cognitive-services-speech-sdk-go/speech"
)

type sdkSession struct {
	stream *audio.PushAudioInputStream
	format *audio.AudioStreamFormat
	acfg   *audio.AudioConfig
	conf   *speech.SpeechConfig
	rec    *speech.SpeechRecognizer
	events chan Event
	sw     *Stopwatch
}

// NewSDKOpener returns an Opener backed by the Azure Speech SDK: continuous recognition on a push stream of
// 16 kHz mono PCM, locale en-US. segmentationMs, when positive, sets the silence that ends a phrase.
func NewSDKOpener(key, region string, segmentationMs int) Opener {
	return func(ctx context.Context) (StreamSession, error) {
		s := &sdkSession{events: make(chan Event, 1024)}
		var err error
		if s.conf, err = speech.NewSpeechConfigFromSubscription(key, region); err != nil {
			return nil, fmt.Errorf("speech config: %w", err)
		}
		_ = s.conf.SetSpeechRecognitionLanguage("en-US")
		if segmentationMs > 0 {
			_ = s.conf.SetProperty(common.SegmentationSilenceTimeoutMs, fmt.Sprint(segmentationMs))
		}
		if s.format, err = audio.GetWaveFormatPCM(16000, 16, 1); err != nil {
			s.Close()
			return nil, err
		}
		if s.stream, err = audio.CreatePushAudioInputStreamFromFormat(s.format); err != nil {
			s.Close()
			return nil, err
		}
		if s.acfg, err = audio.NewAudioConfigFromStreamInput(s.stream); err != nil {
			s.Close()
			return nil, err
		}
		if s.rec, err = speech.NewSpeechRecognizerFromConfig(s.conf, s.acfg); err != nil {
			s.Close()
			return nil, err
		}
		return s, nil
	}
}

func (s *sdkSession) emit(e Event) {
	e.AtMs = s.sw.Ms()
	select {
	case s.events <- e:
	default: // never block the SDK thread; a full buffer means the run is already far over its budget
	}
}

func (s *sdkSession) Start(ctx context.Context, sw *Stopwatch) error {
	s.sw = sw
	s.rec.SpeechStartDetected(func(speech.RecognitionEventArgs) { s.emit(Event{Kind: "speech_start"}) })
	s.rec.SpeechEndDetected(func(speech.RecognitionEventArgs) { s.emit(Event{Kind: "speech_end"}) })
	s.rec.Recognizing(func(e speech.SpeechRecognitionEventArgs) {
		defer e.Close()
		s.emit(Event{Kind: "partial", Text: e.Result.Text})
	})
	s.rec.Recognized(func(e speech.SpeechRecognitionEventArgs) {
		defer e.Close()
		if e.Result.Reason == common.RecognizedSpeech {
			s.emit(Event{Kind: "final", Text: e.Result.Text})
		}
	})
	s.rec.Canceled(func(e speech.SpeechRecognitionCanceledEventArgs) {
		defer e.Close()
		if e.Reason == common.Error {
			s.emit(Event{Kind: "error", Text: cancelReason(e.ErrorCode)})
		}
		s.emit(Event{Kind: "session_end"})
	})
	s.rec.SessionStopped(func(speech.SessionEventArgs) { s.emit(Event{Kind: "session_end"}) })
	select {
	case err := <-s.rec.StartContinuousRecognitionAsync():
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

func cancelReason(c common.CancellationErrorCode) string {
	switch c {
	case common.TooManyRequests:
		return "quota"
	case common.AuthenticationFailure, common.Forbidden:
		return "auth"
	case common.ConnectionFailure, common.ServiceTimeout:
		return "connection"
	}
	return "service"
}

func (s *sdkSession) Write(chunk []byte) error { return s.stream.Write(chunk) }
func (s *sdkSession) EndInput() error          { s.stream.CloseStream(); return nil }
func (s *sdkSession) Events() <-chan Event     { return s.events }

func (s *sdkSession) Close() {
	if s.rec != nil {
		select {
		case <-s.rec.StopContinuousRecognitionAsync():
		default:
		}
		s.rec.Close()
	}
	if s.acfg != nil {
		s.acfg.Close()
	}
	if s.stream != nil {
		s.stream.Close()
	}
	if s.format != nil {
		s.format.Close()
	}
	if s.conf != nil {
		s.conf.Close()
	}
}
