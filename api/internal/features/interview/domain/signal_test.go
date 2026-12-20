package domain

import "testing"

func TestParseSignal(t *testing.T) {
	for text, want := range map[string]Signal{
		"strong": SignalStrong, "adequate": SignalAdequate, "weak": SignalWeak, "off_focus": SignalOffFocus,
		"": SignalNone, "Strong": SignalNone, "excellent": SignalNone, " weak": SignalNone,
	} {
		if got := ParseSignal(text); got != want {
			t.Errorf("ParseSignal(%q) = %q, want %q", text, got, want)
		}
	}
}

func TestSettleSignal(t *testing.T) {
	cases := []struct {
		signal    Signal
		followUps int
		want      Signal
	}{
		{SignalOffFocus, 0, SignalNone},
		{SignalOffFocus, 1, SignalOffFocus},
		{SignalWeak, 0, SignalWeak},
		{SignalStrong, 0, SignalStrong},
		{SignalNone, 2, SignalNone},
	}
	for _, c := range cases {
		if got := SettleSignal(c.signal, c.followUps); got != c.want {
			t.Errorf("SettleSignal(%q, %d) = %q, want %q", c.signal, c.followUps, got, c.want)
		}
	}
}

// The scenarios of the spec, with four planned core questions.
func TestStopsEarly(t *testing.T) {
	const (
		S = SignalStrong
		A = SignalAdequate
		W = SignalWeak
		O = SignalOffFocus
		N = SignalNone
	)
	cases := []struct {
		name    string
		signals []Signal
		count   int32
		want    bool
	}{
		{"three weak in a row stop after 3 of 4", []Signal{W, W, W}, 4, true},
		{"three skips are three weak", []Signal{W, W, W}, 4, true},
		{"off focus counts like weak", []Signal{O, W, W}, 4, true},
		{"two weak are not enough", []Signal{W, W}, 4, false},
		{"a strong answer breaks the run", []Signal{W, S, W}, 4, false},
		{"an adequate answer breaks the run", []Signal{W, W, A}, 4, false},
		{"a missing signal breaks the run", []Signal{W, N, W}, 4, false},
		{"the run after a break counts again", []Signal{S, W, W, W}, 6, true},
		{"the last question completes the session", []Signal{W, W, W}, 3, false},
		{"weak at the end of a full session completes", []Signal{A, W, W, W}, 4, false},
		{"all strong never stops", []Signal{S, S, S}, 8, false},
		{"nothing ended yet", nil, 4, false},
	}
	for _, c := range cases {
		if got := StopsEarly(c.signals, c.count, DefaultEarlyStopRun); got != c.want {
			t.Errorf("%s: StopsEarly(%v, %d) = %v, want %v", c.name, c.signals, c.count, got, c.want)
		}
	}
}

// The run length comes from the configuration; a run below 1 uses the default of 3.
func TestStopsEarlyConfiguredRun(t *testing.T) {
	W, S := SignalWeak, SignalStrong
	cases := []struct {
		name    string
		signals []Signal
		run     int
		want    bool
	}{
		{"a run of 2 stops after two weak", []Signal{W, W}, 2, true},
		{"a run of 5 needs five weak", []Signal{W, W, W, W}, 5, false},
		{"a run of 5 stops after five weak", []Signal{W, W, W, W, W}, 5, true},
		{"a run of 1 stops on one weak", []Signal{S, W}, 1, true},
		{"zero uses the default", []Signal{W, W}, 0, false},
		{"zero uses the default of three", []Signal{W, W, W}, 0, true},
	}
	for _, c := range cases {
		if got := StopsEarly(c.signals, 8, c.run); got != c.want {
			t.Errorf("%s: StopsEarly(%v, 8, %d) = %v, want %v", c.name, c.signals, c.run, got, c.want)
		}
	}
}
