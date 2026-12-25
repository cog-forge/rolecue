package domain

import "testing"

// Practice and a posting that sets no run use the default; a posting's -1 turns the early stop off.
func TestEarlyStopRunFor(t *testing.T) {
	ptr := func(v int32) *int32 { return &v }
	cases := []struct {
		name       string
		configured *int32
		run        int
		ok         bool
	}{
		{"practice or a posting without a run uses the default", nil, DefaultEarlyStopRun, true},
		{"a posting's run is used", ptr(5), 5, true},
		{"a run of 1 is used", ptr(1), 1, true},
		{"-1 turns the early stop off", ptr(EarlyStopDisabled), 0, false},
	}
	for _, c := range cases {
		run, ok := EarlyStopRunFor(c.configured)
		if run != c.run || ok != c.ok {
			t.Errorf("%s: EarlyStopRunFor = (%d, %v), want (%d, %v)", c.name, run, ok, c.run, c.ok)
		}
	}
}
