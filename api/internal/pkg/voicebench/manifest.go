package voicebench

import (
	"context"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Mirror is the pinned copy of L2-ARCTIC v5.0 that KAN-390 measured (CC BY-NC 4.0, attribution in the README).
const Mirror = "https://raw.githubusercontent.com/tienanhdev1401/l2arctic_data/81b4ebae862d238ca58e0367d308b9787511e369"

// TailMs of digital silence is appended to every clip for every arm, so endpointing has the same room.
const TailMs = 2000

// Prompts are the two L2-ARCTIC prompts used by the benchmark: a short one and one with marked terms.
var Prompts = []string{"arctic_a0005", "arctic_a0452"}

var safeName = regexp.MustCompile(`^[A-Za-z0-9_]+$`)

// Clip is one benchmark input.
type Clip struct {
	ID        string // speaker/clip or a synthetic id
	Group     string // vi, zh, ko, synthetic, scenario
	Scenario  string // S1..S7 label
	Audio     Audio  // speech plus the silence tail, at the source rate
	Reference string // expected words; empty for non-speech scenario clips
	StartMs   int64  // speech start
	EoSMs     int64  // end of speech from SpeechSpan
	Synthetic bool
	Source    string
	SHA256    string // of the source file, empty for synthetic clips
}

// SelectionRow is one row of the KAN-390 selection that this benchmark keeps.
type SelectionRow struct{ Speaker, ClipID, L1 string }

// SelectClips reads docs/benchmarks/stt/l2-arctic-selection.csv rows and keeps the benchmark prompts.
func SelectClips(selection io.Reader) ([]SelectionRow, error) {
	records, err := csv.NewReader(selection).ReadAll()
	if err != nil || len(records) < 2 {
		return nil, fmt.Errorf("read selection: %w", err)
	}
	var out []SelectionRow
	for _, r := range records[1:] {
		if len(r) < 3 {
			return nil, errors.New("selection row too short")
		}
		for _, p := range Prompts {
			if r[1] == p {
				if !safeName.MatchString(r[0]) || !safeName.MatchString(r[1]) {
					return nil, fmt.Errorf("unsafe name in selection: %q %q", r[0], r[1])
				}
				out = append(out, SelectionRow{Speaker: r[0], ClipID: r[1], L1: r[2]})
			}
		}
	}
	return out, nil
}

// ExpectedHashes reads source_sha256 per "speaker/clip" from the KAN-390 evidence manifest.
func ExpectedHashes(manifest io.Reader) (map[string]string, error) {
	records, err := csv.NewReader(manifest).ReadAll()
	if err != nil || len(records) < 2 {
		return nil, fmt.Errorf("read evidence manifest: %w", err)
	}
	col := map[string]int{}
	for i, h := range records[0] {
		col[h] = i
	}
	for _, need := range []string{"speaker", "clip_id", "source_sha256"} {
		if _, ok := col[need]; !ok {
			return nil, fmt.Errorf("evidence manifest lacks %q", need)
		}
	}
	out := map[string]string{}
	for _, r := range records[1:] {
		out[r[col["speaker"]]+"/"+r[col["clip_id"]]] = r[col["source_sha256"]]
	}
	return out, nil
}

// Fetcher downloads one corpus file. The default reads the pinned mirror.
type Fetcher func(ctx context.Context, path string) ([]byte, error)

// HTTPFetcher returns a Fetcher for baseURL (Mirror in production).
func HTTPFetcher(baseURL string) Fetcher {
	client := &http.Client{Timeout: 60 * time.Second}
	return func(ctx context.Context, path string) ([]byte, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/"+path, nil)
		if err != nil {
			return nil, err
		}
		resp, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("fetch %s: HTTP %d", path, resp.StatusCode)
		}
		return io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	}
}

// LoadClips downloads (or reuses) the selected clips under dir, checks every WAV against the KAN-390
// checksum, trims nothing, appends the silence tail and computes the speech span. dir is outside the repo.
func LoadClips(ctx context.Context, dir string, rows []SelectionRow, hashes map[string]string, fetch Fetcher) ([]Clip, error) {
	var clips []Clip
	for _, row := range rows {
		id := row.Speaker + "/" + row.ClipID
		want, ok := hashes[id]
		if !ok {
			return nil, fmt.Errorf("no checksum for %s in the KAN-390 manifest", id)
		}
		wavRaw, err := cached(ctx, dir, fetch, row.Speaker+"/wav/"+row.ClipID+".wav")
		if err != nil {
			return nil, err
		}
		sum := sha256.Sum256(wavRaw)
		if got := hex.EncodeToString(sum[:]); got != want {
			return nil, fmt.Errorf("checksum mismatch for %s: have %s want %s", id, got, want)
		}
		txt, err := cached(ctx, dir, fetch, row.Speaker+"/transcript/"+row.ClipID+".txt")
		if err != nil {
			return nil, err
		}
		a, err := ReadWAV(wavRaw)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", id, err)
		}
		start, end, ok := SpeechSpan(a)
		if !ok {
			return nil, fmt.Errorf("%s: no speech found", id)
		}
		clips = append(clips, Clip{
			ID: id, Group: row.L1, Scenario: "S2", Audio: Concat(a, Silence(a.Rate, TailMs)),
			Reference: strings.TrimSpace(string(txt)), StartMs: start, EoSMs: end, Source: Mirror, SHA256: want,
		})
	}
	return clips, nil
}

func cached(ctx context.Context, dir string, fetch Fetcher, rel string) ([]byte, error) {
	path := filepath.Join(dir, filepath.FromSlash(rel))
	if b, err := os.ReadFile(path); err == nil {
		return b, nil
	}
	if fetch == nil {
		return nil, fmt.Errorf("%s is not cached and no fetcher was given", rel)
	}
	b, err := fetch(ctx, rel)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	return b, os.WriteFile(path, b, 0o600)
}

// SeedFor derives a stable noise seed from a label.
func SeedFor(label string) uint64 {
	sum := sha256.Sum256([]byte(label))
	var v uint64
	for _, b := range sum[:8] {
		v = v<<8 | uint64(b)
	}
	return v
}
