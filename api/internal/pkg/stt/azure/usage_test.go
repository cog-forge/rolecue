package azure

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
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

func transcribeRecorded(t *testing.T, status int, body string, data []byte) []aiusage.Completion {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	c, err := New(Config{Key: "test-key", Region: "koreacentral", Timeout: time.Second}, WithEndpoint(server.URL), WithBackoff(time.Millisecond))
	if err != nil {
		t.Fatal(err)
	}
	s := &usageStore{}
	ctx := aiusage.WithRecorder(context.Background(), aiusage.NewRecorder(s))
	_, _ = c.Transcribe(ctx, stt.Audio{Data: data, MimeType: "audio/webm"})
	return s.finished
}

func TestRecordsAudioSeconds(t *testing.T) {
	got := transcribeRecorded(t, 200, `{"durationMilliseconds":12500,"combinedPhrases":[{"text":"hi"}]}`, []byte("a"))
	if len(got) != 1 || got[0].Status != aiusage.StatusSucceeded {
		t.Fatalf("%+v", got)
	}
	c := got[0]
	if c.Call.Provider != "azure_speech" || c.Call.Model != "fast-transcription" || c.Call.Region != "koreacentral" {
		t.Errorf("%+v", c.Call)
	}
	if len(c.Quantities) != 1 || c.Quantities[0].Meter != aiusage.AudioSeconds || c.Quantities[0].Thousandths != 12500 {
		t.Errorf("%+v", c.Quantities)
	}
}

func TestNoSpeechIsStillBilled(t *testing.T) {
	got := transcribeRecorded(t, 200, `{"durationMilliseconds":4000,"combinedPhrases":[]}`, []byte("a"))
	if got[0].Status != aiusage.StatusSucceeded || got[0].Quantities[0].Thousandths != 4000 {
		t.Fatalf("%+v", got[0])
	}
}

func TestTranscriptionFailures(t *testing.T) {
	for status, want := range map[int]aiusage.Status{429: aiusage.StatusFailed, 401: aiusage.StatusFailed, 500: aiusage.StatusUnknown, 504: aiusage.StatusUnknown} {
		if got := transcribeRecorded(t, status, "private", []byte("a")); got[0].Status != want || len(got[0].Quantities) != 0 {
			t.Errorf("%d: %+v", status, got[0])
		}
	}
	if got := transcribeRecorded(t, 200, "not json", []byte("a")); got[0].Status != aiusage.StatusUnknown {
		t.Errorf("unreadable reply: %+v", got[0])
	}
}

// Every attempt reaches the provider, so every attempt is in the ledger.
func TestRetriesAreRecordedOneByOne(t *testing.T) {
	if got := transcribeRecorded(t, 429, "private", []byte("a")); len(got) != 3 {
		t.Fatalf("%d calls recorded, want 3", len(got))
	}
}

func TestEmptyAudioRecordsNothing(t *testing.T) {
	if got := transcribeRecorded(t, 200, `{}`, nil); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
}
