package runtime

import (
	"context"
	"strings"
	"sync"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage/aiusagetest"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

type labels struct {
	mu    sync.Mutex
	calls []aiusage.Call
}

func (l *labels) see(ctx context.Context) {
	call := aiusagetest.Labels(ctx)
	l.mu.Lock()
	defer l.mu.Unlock()
	l.calls = append(l.calls, call)
}

func (l *labels) tasks() map[string]aiusage.Call {
	l.mu.Lock()
	defer l.mu.Unlock()
	byTask := map[string]aiusage.Call{}
	for _, c := range l.calls {
		byTask[c.Task] = c
	}
	return byTask
}

type labelledSynth struct {
	tts.Synthesizer
	seen *labels
}

func (s labelledSynth) Synthesize(ctx context.Context, r tts.Request) (tts.Result, error) {
	s.seen.see(ctx)
	return s.Synthesizer.Synthesize(ctx, r)
}

type labelledTranscriber struct {
	Transcriber
	seen *labels
}

func (s labelledTranscriber) Transcribe(ctx context.Context, a Audio) (Transcript, error) {
	s.seen.see(ctx)
	return s.Transcriber.Transcribe(ctx, a)
}

func TestTurnsCarryTheInterviewID(t *testing.T) {
	seen := &labels{}
	h := newHarness(t, newFakeSessions(domain.TypePractice, "Why Go?", "Why this role?"),
		withSynthesizer(labelledSynth{tts.NewFake(), seen}), withTranscriber(labelledTranscriber{NewFakeTranscriber(), seen}))
	c, _, _ := h.connect()
	c.listen("played-1", 1)
	c.send(TypeAnswerAudio, "answer-1", AnswerAudio{Position: 1, Chunk: 0, Final: true, MimeType: "audio/webm;codecs=opus", Audio: webm(strings.Repeat("a", 100))})
	c.expectState(StateProcessing)
	var accepted AnswerAccepted
	c.expect(TypeAnswerAccepted, &accepted)

	got := seen.tasks()
	for _, task := range []string{"tts_interviewer", "stt_answer"} {
		if got[task].InterviewID != testSession {
			t.Errorf("%s: %+v (seen %v)", task, got[task], got)
		}
	}
}

func TestSpeechCheckIsLabelled(t *testing.T) {
	seen := &labels{}
	checker := NewSpeechChecker(labelledTranscriber{NewFakeTranscriber(), seen}, 0)
	if _, err := checker.Check(context.Background(), "audio/webm", webm("hello")); err != nil {
		t.Fatal(err)
	}
	if _, ok := seen.tasks()["stt_speech_check"]; !ok {
		t.Fatalf("seen %+v", seen.calls)
	}
}
