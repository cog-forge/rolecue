package service

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/voice/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage/aiusagetest"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

type labelledSynth struct {
	tts.Synthesizer
	task *string
}

func (s labelledSynth) Synthesize(ctx context.Context, r tts.Request) (tts.Result, error) {
	*s.task = aiusagetest.Labels(ctx).Task
	return s.Synthesizer.Synthesize(ctx, r)
}

func TestPreviewIsLabelled(t *testing.T) {
	var task string
	repo := &fakeRepository{target: domain.PreviewTarget{ProviderVoiceID: "v", Locale: "en-US"}}
	if _, err := newServiceWith(t, repo, labelledSynth{tts.NewFake(), &task}).Preview(context.Background(), "candidate", uuid.New()); err != nil {
		t.Fatal(err)
	}
	if task != "tts_voice_preview" {
		t.Fatalf("task = %q", task)
	}
}
