package voicebench

import (
	"math"
	"sort"
)

// Unset marks an event that never happened. It is -1, never 0, because 0 is a legal time.
const Unset int64 = -1

// Marks are one run's timestamps in milliseconds since the clip's stream started.
type Marks struct {
	SpeechStart, EndOfSpeech        int64
	FirstPartial, Final, ReplyStart int64
}

// NewMarks starts a run with only the clip's own marks known.
func NewMarks(start, eos int64) Marks {
	return Marks{SpeechStart: start, EndOfSpeech: eos, FirstPartial: Unset, Final: Unset, ReplyStart: Unset}
}

// FirstPartialAfterStart is the wait for the first partial transcript, from the start of speech.
func (m Marks) FirstPartialAfterStart() (int64, bool) { return since(m.FirstPartial, m.SpeechStart) }

// FinalAfterEOS is the wait for the final transcript, from the end of speech.
func (m Marks) FinalAfterEOS() (int64, bool) { return since(m.Final, m.EndOfSpeech) }

// ReplyAfterEOS is the wait for the first audible reply, from the end of speech.
func (m Marks) ReplyAfterEOS() (int64, bool) { return since(m.ReplyStart, m.EndOfSpeech) }

func since(event, origin int64) (int64, bool) {
	if event < 0 || origin < 0 {
		return 0, false
	}
	return event - origin, true
}

// Event is something a provider reported during a run.
type Event struct {
	Kind string // speech_start, speech_end, partial, final, reply_audio
	AtMs int64
	Text string
}

// Summary is the aggregate of one measurement. P95 is claimed only from 20 samples.
type Summary struct {
	N             int
	Median        float64
	Min, Max, P95 float64
	HasP95        bool
}

// Summarize aggregates millisecond samples; N is 0 for no samples.
func Summarize(values []int64) Summary {
	if len(values) == 0 {
		return Summary{}
	}
	v := append([]int64(nil), values...)
	sort.Slice(v, func(i, j int) bool { return v[i] < v[j] })
	s := Summary{N: len(v), Min: float64(v[0]), Max: float64(v[len(v)-1])}
	if n := len(v); n%2 == 1 {
		s.Median = float64(v[n/2])
	} else {
		s.Median = float64(v[n/2-1]+v[n/2]) / 2
	}
	if len(v) >= 20 {
		s.HasP95 = true
		s.P95 = float64(v[int(math.Ceil(0.95*float64(len(v))))-1])
	}
	return s
}

// Interrupted reports whether the provider reacted to a clip that holds no answer: a speech-start event
// or a non-empty partial or final transcript. It is the false-interruption test for scenario S6.
func Interrupted(events []Event) bool {
	for _, e := range events {
		switch e.Kind {
		case "speech_start":
			return true
		case "partial", "final":
			if e.Text != "" {
				return true
			}
		}
	}
	return false
}

// PrematureFinals counts non-empty final transcripts that arrived before the true end of speech: the
// provider thought the turn or phrase was over while the speaker was only pausing.
func PrematureFinals(events []Event, eosMs int64) int {
	n := 0
	for _, e := range events {
		if e.Kind == "final" && e.Text != "" && e.AtMs < eosMs {
			n++
		}
	}
	return n
}

// BargeInDelay is the time from the onset of overlapping speech to the provider's speech-start event.
func BargeInDelay(events []Event, onsetMs int64) (int64, bool) {
	for _, e := range events {
		if e.Kind == "speech_start" && e.AtMs >= onsetMs-50 {
			return e.AtMs - onsetMs, true
		}
	}
	return 0, false
}

// JoinFinals concatenates the final transcripts in arrival order.
func JoinFinals(events []Event) string {
	out := ""
	for _, e := range events {
		if e.Kind == "final" && e.Text != "" {
			if out != "" {
				out += " "
			}
			out += e.Text
		}
	}
	return out
}

// PartialChanges counts how many words of an earlier partial were rewritten by the next one: the
// instability of a streaming transcript. Partials are compared by word position.
func PartialChanges(events []Event) int {
	var prev []string
	changes := 0
	for _, e := range events {
		if e.Kind != "partial" {
			continue
		}
		cur := splitWords(e.Text)
		for i := 0; i < len(prev) && i < len(cur); i++ {
			if prev[i] != cur[i] {
				changes++
			}
		}
		prev = cur
	}
	return changes
}

func splitWords(s string) []string {
	var out []string
	cur := ""
	for _, r := range s {
		if r == ' ' || r == '\n' || r == '\t' {
			if cur != "" {
				out = append(out, cur)
				cur = ""
			}
			continue
		}
		cur += string(r)
	}
	if cur != "" {
		out = append(out, cur)
	}
	return out
}

// PrematureReplies counts replies whose first audio started before the end of speech: the service cut the turn
// while the Candidate was still talking.
func PrematureReplies(events []Event, eosMs int64) int {
	n := 0
	for _, e := range events {
		if e.Kind == "reply_audio" && e.AtMs < eosMs {
			n++
		}
	}
	return n
}
