package benchmark

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
)

func TestWordAlignment(t *testing.T) {
	for _, tc := range []struct {
		ref, heard string
		want       WordCounts
	}{
		{"OAuth, v2!", "oauth v2", WordCounts{Reference: 2}},
		{"one two three", "one blue three", WordCounts{Substitutions: 1, Reference: 3}},
		{"one two three", "one three", WordCounts{Deletions: 1, Reference: 3}},
		{"one two three", "one two three four", WordCounts{Insertions: 1, Reference: 3}},
		{"one two three", "", WordCounts{Deletions: 3, Reference: 3}},
	} {
		if got, _ := align(words(tc.ref), words(tc.heard)); got != tc.want {
			t.Errorf("%q vs %q: %v, want %v", tc.ref, tc.heard, got, tc.want)
		}
	}
	_, matches := align(words("a race condition"), words("a race unexpected condition"))
	if got := termErrors([]termSpan{{1, 2}}, matches); got != 1 {
		t.Fatalf("marked term with an internal insertion = %d errors", got)
	}
}

func TestWaitForRequestHonorsPaceAndCancellation(t *testing.T) {
	next := time.Now().Add(time.Millisecond)
	if !waitForRequest(t.Context(), next) || time.Now().Before(next) {
		t.Fatal("request allowed before its scheduled start")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if waitForRequest(ctx, time.Now().Add(time.Hour)) {
		t.Fatal("canceled run was allowed to make a request")
	}
}

func TestEvidenceFromFixture(t *testing.T) {
	root := t.TempDir()
	var manifest strings.Builder
	manifest.WriteString(strings.Join(selectionHeader, ",") + "\n")
	for _, id := range []string{"arctic_a0001", "arctic_a0002", "arctic_a0003", "arctic_a0004"} {
		for name, content := range map[string][]byte{"wav/" + id + ".wav": waveFixture(), "transcript/" + id + ".txt": []byte("Race condition occurs")} {
			path := filepath.Join(root, "HQTV", name)
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, content, 0o600); err != nil {
				t.Fatal(err)
			}
		}
		manifest.WriteString("HQTV," + id + ",vi,race condition,,,\n")
	}
	corpus, err := LoadCorpus(root, strings.NewReader(manifest.String()))
	if err != nil {
		t.Fatal(err)
	}
	if corpus.Size() != 8 || corpus.Duration() != 80*time.Millisecond || corpus.clips[0].sourceHash != corpus.clips[1].sourceHash || corpus.clips[0].audioHash == corpus.clips[1].audioHash {
		t.Fatal("corpus did not stage the expected clean/noisy pairs")
	}
	if again, err := noisyWave(corpus.clips[0].audio, corpus.clips[1].seed); err != nil || !bytes.Equal(again, corpus.clips[1].audio) {
		t.Fatal("noise variant was not reproducible")
	}

	fixture := &stubTranscriber{t: t, rows: []Result{
		{Status: OK, Text: "Race condition occurs", Confidence: score(0.65)},
		{Status: OK, Text: "Condition occurs", Confidence: score(0.75)},
		{Status: NoSpeech}, {Status: Failed},
		{Status: OK, Text: "Race condition happens"},
		{Status: OK, Text: "Race condition occurs again", Confidence: score(0)},
		{Status: OK, Text: "Race condition occurs", Confidence: score(0.70)},
		{Status: OK, Text: "Race condition occurs", Confidence: score(0.90)},
	}}
	capture := Run(t.Context(), corpus, fixture, func(error) string { return "unreachable" }, Metadata{MeasuredAt: time.Unix(0, 0), Region: "test"}, 0)
	if fixture.calls != corpus.Size() || !capture.Incomplete() {
		t.Fatal("expected exactly one request per input with a visible failed response")
	}
	files, err := Evidence(corpus, capture, map[string]bool{"HQTV/arctic_a0003/pink_noise": true})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"| All | 7 | 21 | 1 | 4 | 1 | 28.57% | 1 | 1 | 0 | 1 | 2/7 |",
		"| All | 0.70 | 1 | 1/3 | 1/2 | 2 | 1/2 |",
		"**Incomplete run.**",
	} {
		if !strings.Contains(files["report.md"], want) {
			t.Errorf("report is missing %q:\n%s", want, files["report.md"])
		}
	}
	for _, file := range []string{"manifest.csv", "clips.csv"} {
		if strings.Count(files[file], "\n") != 9 || strings.Contains(files[file], "Race condition occurs") {
			t.Fatalf("%s did not contain one row per input or exposed a transcript", file)
		}
	}
	capture.Rows[0].AudioHash = "different"
	if _, err := Evidence(corpus, capture, nil); err == nil {
		t.Fatal("accepted mismatched inputs during replay")
	}
	limited := &stubTranscriber{t: t, rows: []Result{{Status: Failed}}}
	stopped := Run(t.Context(), corpus, limited, func(error) string { return "rate_limited" }, Metadata{}, 0)
	if limited.calls != 1 || len(stopped.Rows) != corpus.Size() || stopped.Rows[0].Status != Failed || stopped.Rows[1].Status != NotRun {
		t.Fatal("a rate-limited run should stop calling Azure and retain every input row")
	}
}

func score(value float64) *float64 { return &value }

type stubTranscriber struct {
	t     *testing.T
	rows  []Result
	calls int
}

func (s *stubTranscriber) Transcribe(_ context.Context, audio stt.Audio) (stt.Transcript, error) {
	if audio.MimeType != "audio/wav" || len(audio.Data) < 44 {
		s.t.Fatalf("invalid fixture audio: %s", audio.MimeType)
	}
	result := s.rows[s.calls]
	s.calls++
	switch result.Status {
	case Failed:
		return stt.Transcript{}, errors.New("fixture failure")
	case NoSpeech:
		return stt.Transcript{}, stt.ErrNoSpeech
	default:
		return stt.Transcript{Text: result.Text, Confidence: result.Confidence}, nil
	}
}

func waveFixture() []byte {
	const sampleBytes = 160
	data := make([]byte, 44+sampleBytes)
	copy(data, "RIFF")
	copy(data[8:], "WAVEfmt ")
	copy(data[36:], "data")
	for offset, value := range map[int]uint32{4: uint32(len(data) - 8), 16: 16, 20: 0x10001, 24: 8000, 28: 16000, 32: 0x100002, 40: sampleBytes} {
		binary.LittleEndian.PutUint32(data[offset:], value)
	}
	for i := 44; i < len(data); i += 2 {
		binary.LittleEndian.PutUint16(data[i:], uint16(800+i))
	}
	return data
}
