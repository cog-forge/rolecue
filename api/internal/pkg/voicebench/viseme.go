package voicebench

import "math"

// Viseme is one mouth shape: Azure viseme id and its offset from the start of the audio.
type Viseme struct {
	OffsetMs int64
	ID       int
}

// DriftLimitMs is the G5 pass line for the last viseme against the audio length.
const DriftLimitMs = 150

// VisemeCheck is the objective mouth-quality proxy of one utterance.
type VisemeCheck struct {
	Count        int
	Monotonic    bool
	LastOffsetMs int64
	AudioMs      int64
	DriftMs      int64 // audio length minus the last viseme offset
	Correlation  float64
	HasCorr      bool
	Pass         bool // coverage, monotonic offsets and drift within the limit
}

// openness is a rough mouth-opening value per Azure viseme id (0 = closed or silent). It is a proxy for
// the energy correlation only; the avatar maps visemes with its own table.
var openness = map[int]float64{
	0: 0, 1: 0.8, 2: 1, 3: 0.8, 4: 0.7, 5: 0.4, 6: 0.5, 7: 0.3, 8: 0.6, 9: 0.8, 10: 0.8, 11: 0.9,
	12: 0.4, 13: 0.3, 14: 0.4, 15: 0.2, 16: 0.3, 17: 0.3, 18: 0.2, 19: 0.3, 20: 0.3, 21: 0,
}

// CheckVisemes validates a timeline against the audio. envelope is the audio's RMS per 20 ms frame (nil to
// skip the correlation).
func CheckVisemes(v []Viseme, audioMs int64, envelope []float64) VisemeCheck {
	c := VisemeCheck{Count: len(v), Monotonic: true, AudioMs: audioMs}
	if len(v) == 0 {
		return c
	}
	for i := 1; i < len(v); i++ {
		if v[i].OffsetMs < v[i-1].OffsetMs {
			c.Monotonic = false
		}
	}
	c.LastOffsetMs = v[len(v)-1].OffsetMs
	c.DriftMs = audioMs - c.LastOffsetMs
	if len(envelope) > 3 {
		open := make([]float64, len(envelope))
		j := 0
		cur := 0.0
		for i := range open {
			t := int64(i) * 20
			for j < len(v) && v[j].OffsetMs <= t {
				cur = openness[v[j].ID]
				j++
			}
			open[i] = cur
		}
		c.Correlation, c.HasCorr = pearson(open, envelope)
	}
	c.Pass = c.Count > 0 && c.Monotonic && absInt64(c.DriftMs) <= DriftLimitMs
	return c
}

func absInt64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}

func pearson(a, b []float64) (float64, bool) {
	n := float64(len(a))
	if len(a) != len(b) || len(a) < 2 {
		return 0, false
	}
	var sa, sb float64
	for i := range a {
		sa += a[i]
		sb += b[i]
	}
	ma, mb := sa/n, sb/n
	var cov, va, vb float64
	for i := range a {
		cov += (a[i] - ma) * (b[i] - mb)
		va += (a[i] - ma) * (a[i] - ma)
		vb += (b[i] - mb) * (b[i] - mb)
	}
	if va == 0 || vb == 0 {
		return 0, false
	}
	return cov / math.Sqrt(va*vb), true
}
