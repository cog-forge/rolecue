package voicebench

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"testing"
)

func TestBuildCorpusAndPlan(t *testing.T) {
	wav := Concat(Silence(16000, 100), tone(16000, 1500, 6000), Silence(16000, 100)).WAV()
	sum := sha256.Sum256(wav)
	h := hex.EncodeToString(sum[:])
	sel := "speaker,clip_id,l1,terms,replace_from,replace_to,correction_reason\n"
	ev := "speaker,clip_id,source_sha256\n"
	for _, sp := range []struct{ id, l1 string }{{"HQTV", "vi"}, {"PNV", "vi"}, {"BWC", "zh"}} {
		for _, p := range []string{"arctic_a0005", "arctic_a0018", "arctic_a0452"} {
			sel += sp.id + "," + p + "," + sp.l1 + ",,,,\n"
			ev += sp.id + "," + p + "," + h + "\n"
		}
	}
	fetch := func(_ context.Context, p string) ([]byte, error) {
		if strings.HasSuffix(p, ".txt") {
			return []byte("one two three"), nil
		}
		return wav, nil
	}
	c, err := BuildCorpus(context.Background(), t.TempDir(), sel, ev, fetch)
	if err != nil {
		t.Fatal(err)
	}
	if len(c.S2) != 6 || len(c.Long) != 2 || c.Long[0].ID != "long/HQTV" {
		t.Fatalf("S2=%d long=%d", len(c.S2), len(c.Long))
	}
	if c.Long[0].Reference != "one two three one two three one two three" {
		t.Fatalf("long reference %q", c.Long[0].Reference)
	}
	lines := Plan(c, &FastArm{}, &StreamArm{CommitAtEOS: true}, &StreamArm{}, &VoiceLiveArm{})
	runs, secs, usd := PlanTotals(lines)
	if runs == 0 || secs <= 0 || usd <= 0 {
		t.Fatalf("plan %d %v %v", runs, secs, usd)
	}
}
