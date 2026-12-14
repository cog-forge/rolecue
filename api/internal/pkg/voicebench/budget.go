package voicebench

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strconv"
	"sync"
)

// Caps are the approved limits of one live run. A zero cap is refused: the run must state all three.
type Caps struct {
	AudioSeconds int
	Sessions     int
	USD          float64
}

// ErrOverBudget is returned by Tally.Charge, before the call it would have paid for.
var ErrOverBudget = errors.New("voicebench: call would exceed an approved cap")

// Charge is the planned cost of one provider call.
type Charge struct {
	Label        string
	AudioSeconds float64
	Characters   int
	USD          float64
}

// Tally is the running spend of a run. It is safe for concurrent use.
type Tally struct {
	mu       sync.Mutex
	caps     Caps
	audio    float64
	chars    int
	sessions int
	usd      float64
	rows     [][]string
	entries  []Spend
}

// NewTally validates the caps.
func NewTally(c Caps) (*Tally, error) {
	if c.AudioSeconds <= 0 || c.Sessions <= 0 || c.USD <= 0 {
		return nil, errors.New("voicebench: -max-audio-seconds, -max-sessions and -max-usd are all required")
	}
	return &Tally{caps: c}, nil
}

// Charge records the call, or returns ErrOverBudget without recording it.
func (t *Tally) Charge(c Charge) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	switch {
	case t.audio+c.AudioSeconds > float64(t.caps.AudioSeconds),
		t.sessions+1 > t.caps.Sessions,
		t.usd+c.USD > t.caps.USD:
		return fmt.Errorf("%w: %s (audio %.0f/%ds, sessions %d/%d, usd %.2f/%.2f)", ErrOverBudget, c.Label,
			t.audio, t.caps.AudioSeconds, t.sessions, t.caps.Sessions, t.usd, t.caps.USD)
	}
	t.audio += c.AudioSeconds
	t.chars += c.Characters
	t.sessions++
	t.usd += c.USD
	t.entries = append(t.entries, Spend{Label: c.Label, AudioSeconds: c.AudioSeconds, Characters: c.Characters, USD: c.USD})
	t.rows = append(t.rows, []string{c.Label, f(c.AudioSeconds), strconv.Itoa(c.Characters), f(c.USD),
		f(t.audio), strconv.Itoa(t.chars), strconv.Itoa(t.sessions), f(t.usd)})
	return nil
}

// Totals returns the cumulative audio seconds, characters, sessions and estimated USD.
func (t *Tally) Totals() (audio float64, chars, sessions int, usd float64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.audio, t.chars, t.sessions, t.usd
}

// Refund removes a charge of a call that never reached the provider.
func (t *Tally) Refund(c Charge) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.audio -= c.AudioSeconds
	t.chars -= c.Characters
	t.sessions--
	t.usd -= c.USD
	t.entries = append(t.entries, Spend{Label: "refund " + c.Label, AudioSeconds: -c.AudioSeconds, Characters: -c.Characters, USD: -c.USD})
	t.rows = append(t.rows, []string{"refund " + c.Label, f(-c.AudioSeconds), strconv.Itoa(-c.Characters), f(-c.USD),
		f(t.audio), strconv.Itoa(t.chars), strconv.Itoa(t.sessions), f(t.usd)})
}

// CSV writes tally.csv: one row per call with cumulative columns.
func (t *Tally) CSV(w io.Writer) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"call", "audio_seconds", "characters", "usd", "cum_audio_seconds", "cum_characters", "cum_sessions", "cum_usd"})
	_ = cw.WriteAll(t.rows)
	cw.Flush()
	return cw.Error()
}

func f(v float64) string { return strconv.FormatFloat(v, 'f', 3, 64) }

// Entries returns every charge and refund in order.
func (t *Tally) Entries() []Spend {
	t.mu.Lock()
	defer t.mu.Unlock()
	return append([]Spend(nil), t.entries...)
}
