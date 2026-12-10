package sdk

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

type usageStore struct{ finished []aiusage.Completion }

func (s *usageStore) Insert(context.Context, aiusage.Call) error { return nil }
func (s *usageStore) Finish(_ context.Context, c aiusage.Completion) error {
	s.finished = append(s.finished, c)
	return nil
}
func (s *usageStore) Defer(context.Context, uuid.UUID, string) error { return nil }
func (s *usageStore) FindByRef(context.Context, string) (aiusage.Call, bool, error) {
	return aiusage.Call{}, false, nil
}

func synthesizeRecorded(t *testing.T, steps ...step) []aiusage.Completion {
	t.Helper()
	synth := newTest(t, &fakeEngine{steps: steps})
	s := &usageStore{}
	ctx := aiusage.WithRecorder(context.Background(), aiusage.NewRecorder(s))
	_, _ = synth.Synthesize(ctx, tts.Request{Text: "hello", ProviderVoiceID: "en-US-Ava:DragonHDLatestNeural"})
	return s.finished
}

func TestSDKRecordsEachAttempt(t *testing.T) {
	got := synthesizeRecorded(t, step{err: &canceledError{code: codeServiceUnavailable}}, step{audio: []byte("a")})
	if len(got) != 2 || got[0].Status != aiusage.StatusUnknown || got[1].Status != aiusage.StatusSucceeded ||
		got[1].Quantities[0].Thousandths != 5000 || got[1].Call.Model != "neural-hd" || got[1].Call.Region != "koreacentral" {
		t.Fatalf("%+v", got)
	}
}

func TestSDKRefusalIsFailed(t *testing.T) {
	for _, code := range []cancelCode{codeAuthenticationFailure, codeBadRequest} {
		got := synthesizeRecorded(t, step{err: &canceledError{code: code}})
		if len(got) != 1 || got[0].Status != aiusage.StatusFailed {
			t.Errorf("%v: %+v", code, got)
		}
	}
}
