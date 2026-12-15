package voicebench

import (
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"slices"
	"strings"
)

// LongSpeakers are the two Vietnamese speakers whose six prompts are joined into the S3 long answers.
var LongSpeakers = []string{"HQTV", "PNV"}

// SelectSpeakers returns every selected prompt of the given speakers.
func SelectSpeakers(selection io.Reader, speakers ...string) ([]SelectionRow, error) {
	records, err := csv.NewReader(selection).ReadAll()
	if err != nil || len(records) < 2 {
		return nil, fmt.Errorf("read selection: %w", err)
	}
	var out []SelectionRow
	for _, r := range records[1:] {
		if len(r) >= 3 && slices.Contains(speakers, r[0]) && safeName.MatchString(r[0]) && safeName.MatchString(r[1]) {
			out = append(out, SelectionRow{Speaker: r[0], ClipID: r[1], L1: r[2]})
		}
	}
	return out, nil
}

// BuildCorpus loads the 16 S2 clips and the 2 S3 long answers. Files come from cacheDir, or from fetch (the
// pinned mirror) when missing; every WAV is checked against the KAN-390 checksum.
func BuildCorpus(ctx context.Context, cacheDir string, selection, evidence string, fetch Fetcher) (Corpus, error) {
	rows, err := SelectClips(strings.NewReader(selection))
	if err != nil {
		return Corpus{}, err
	}
	hashes, err := ExpectedHashes(strings.NewReader(evidence))
	if err != nil {
		return Corpus{}, err
	}
	clips, err := LoadClips(ctx, cacheDir, rows, hashes, fetch)
	if err != nil {
		return Corpus{}, err
	}
	c := Corpus{S2: clips}
	for _, sp := range LongSpeakers {
		six, err := SelectSpeakers(strings.NewReader(selection), sp)
		if err != nil || len(six) == 0 {
			return Corpus{}, fmt.Errorf("no prompts selected for %s", sp)
		}
		parts, err := LoadClips(ctx, cacheDir, six, hashes, fetch)
		if err != nil {
			return Corpus{}, err
		}
		c.Long = append(c.Long, LongClip("long/"+sp, parts))
	}
	return c, nil
}

// PlanLine is one row of the dry run.
type PlanLine struct {
	Arm, Scenario string
	Runs          int
	Seconds       float64
	USD           float64
	Estimated     bool // synthetic inputs are estimated until they are built
}

// Plan lists what each phase would send, from the real clips for S2 and S3 and from fixed estimates for
// the synthetic scenarios. Phase 1 is A, A1, S4 and S8; Phase 2 is B, S5 to S7 and the Voice Live voice.
func Plan(c Corpus, fast, commit, free, vl Arm) []PlanLine {
	var lines []PlanLine
	add := func(arm Arm, name, scenario string, clips []Clip) {
		l := PlanLine{Arm: name, Scenario: scenario}
		for _, clip := range clips {
			s := arm.Seconds(Input{Clip: clip})
			l.Runs++
			l.Seconds += s
			u, _ := CallUSD(arm.Kind(), s, 0)
			l.USD += u
		}
		lines = append(lines, l)
	}
	est := func(name, kind, scenario string, n int, secEach float64) {
		u, _ := CallUSD(kind, secEach, 0)
		lines = append(lines, PlanLine{Arm: name, Scenario: scenario, Runs: n, Seconds: float64(n) * secEach, USD: float64(n) * u, Estimated: true})
	}
	for _, p := range []struct {
		arm  Arm
		name string
	}{{fast, "a"}, {commit, "a1"}, {vl, "b"}} {
		add(p.arm, p.name, "S2", c.S2)
		add(p.arm, p.name, "S3", c.Long)
		est(p.name, p.arm.Kind(), "S4", len(TechScripts), 17)
	}
	for _, p := range []struct {
		arm  Arm
		name string
	}{{free, "a1"}, {vl, "b"}} {
		est(p.name, p.arm.Kind(), "S5", 3, 8.5)
		est(p.name, p.arm.Kind(), "S6", 6, 5)
		est(p.name, p.arm.Kind(), "S7", 3, 8)
	}
	tu, _ := CallUSD("tts", 0, 1)
	lines = append(lines, PlanLine{Arm: "tts", Scenario: "S4/S5/S6 inputs", Runs: 5, USD: tu * 1100, Estimated: true})
	lines = append(lines, PlanLine{Arm: "tts", Scenario: "S8 sdk+rest", Runs: 12, USD: tu * 3000, Estimated: true})
	vu, _ := CallUSD("voicelive", 15, 0)
	lines = append(lines, PlanLine{Arm: "b", Scenario: "S8 speak", Runs: len(Questions), Seconds: float64(len(Questions)) * 15, USD: float64(len(Questions)) * vu, Estimated: true})
	return lines
}

// PlanTotals sums a plan.
func PlanTotals(lines []PlanLine) (runs int, seconds, usd float64) {
	for _, l := range lines {
		runs += l.Runs
		seconds += l.Seconds
		usd += l.USD
	}
	return
}
