package voicebench

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"testing"
)

func TestSelectClipsKeepsBenchmarkPrompts(t *testing.T) {
	csvText := "speaker,clip_id,l1,terms\nHQTV,arctic_a0005,vi,\nHQTV,arctic_a0018,vi,\nBWC,arctic_a0452,zh,oilers\n"
	rows, err := SelectClips(strings.NewReader(csvText))
	if err != nil || len(rows) != 2 || rows[1].Speaker != "BWC" {
		t.Fatalf("rows=%v err=%v", rows, err)
	}
	if _, err := SelectClips(strings.NewReader("speaker,clip_id,l1\n../x,arctic_a0005,vi\n")); err == nil {
		t.Fatal("unsafe speaker names must be refused")
	}
}

func TestLoadClipsVerifiesChecksumAndAppendsTail(t *testing.T) {
	wav := Concat(Silence(16000, 100), tone(16000, 800, 6000), Silence(16000, 100)).WAV()
	sum := sha256.Sum256(wav)
	hashes := map[string]string{"HQTV/arctic_a0005": hex.EncodeToString(sum[:])}
	fetch := func(_ context.Context, p string) ([]byte, error) {
		if strings.HasSuffix(p, ".txt") {
			return []byte("Will we ever forget it\n"), nil
		}
		return wav, nil
	}
	rows := []SelectionRow{{"HQTV", "arctic_a0005", "vi"}}
	clips, err := LoadClips(context.Background(), t.TempDir(), rows, hashes, fetch)
	if err != nil || len(clips) != 1 {
		t.Fatal(err)
	}
	c := clips[0]
	if c.Reference != "Will we ever forget it" || c.EoSMs < 880 || c.EoSMs > 920 {
		t.Fatalf("ref=%q eos=%d", c.Reference, c.EoSMs)
	}
	if got := c.Audio.DurationMs(); got != 1000+TailMs {
		t.Fatalf("tail not appended: %d", got)
	}
	hashes["HQTV/arctic_a0005"] = "00"
	if _, err := LoadClips(context.Background(), t.TempDir(), rows, hashes, fetch); err == nil {
		t.Fatal("a wrong checksum must abort")
	}
}

func TestSeedForIsStable(t *testing.T) {
	first := SeedFor("a")
	if first != SeedFor("a") || first == SeedFor("b") {
		t.Fatal("seed must be stable and label specific")
	}
}
