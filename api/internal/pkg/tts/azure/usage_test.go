package azure_test

import (
	"context"
	"net/http"
	"sync/atomic"
	"testing"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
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

func recording(s *usageStore) context.Context {
	return aiusage.WithRecorder(context.Background(), aiusage.NewRecorder(s))
}

func TestEachAttemptIsRecorded(t *testing.T) {
	var n atomic.Int32
	c, _ := stub(t, func(w http.ResponseWriter, r *http.Request) {
		if n.Add(1) == 1 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		ok(w, r)
	})
	s := &usageStore{}
	if _, err := c.Synthesize(recording(s), req("héllo")); err != nil {
		t.Fatal(err)
	}
	if len(s.finished) != 2 {
		t.Fatalf("finished %+v", s.finished)
	}
	first, second := s.finished[0], s.finished[1]
	if first.Status != aiusage.StatusUnknown || len(first.Quantities) != 0 {
		t.Errorf("first: %+v", first)
	}
	if second.Status != aiusage.StatusSucceeded || second.Quantities[0].Meter != aiusage.Characters ||
		second.Quantities[0].Thousandths != int64(utf8.RuneCountInString("héllo"))*1000 {
		t.Errorf("second: %+v", second)
	}
	if second.Call.Provider != "azure_speech" || second.Call.Model != "neural" || second.Call.Region != "koreacentral" {
		t.Errorf("call: %+v", second.Call)
	}
	if first.Call.OperationID != second.Call.OperationID {
		t.Error("retries of one synthesis must share an operation")
	}
}

func TestRefusedSynthesisIsFailed(t *testing.T) {
	for _, code := range []int{400, 401} {
		c, _ := stub(t, status(code))
		s := &usageStore{}
		_, _ = c.Synthesize(recording(s), req("hi"))
		if len(s.finished) != 1 || s.finished[0].Status != aiusage.StatusFailed || len(s.finished[0].Quantities) != 0 {
			t.Errorf("%d: %+v", code, s.finished)
		}
	}
}

func TestEmptyAudioAfterOKIsStillBilled(t *testing.T) {
	c, _ := stub(t, status(http.StatusOK))
	s := &usageStore{}
	_, _ = c.Synthesize(recording(s), req("..."))
	if len(s.finished) != 1 || s.finished[0].Status != aiusage.StatusSucceeded {
		t.Fatalf("%+v", s.finished)
	}
}
