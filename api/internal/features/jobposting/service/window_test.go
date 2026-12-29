package service

import "testing"

func TestCheckWindow(t *testing.T) {
	hours := func(h int32) *int32 { return &h }
	for _, test := range []struct {
		name    string
		in      *int32
		refused bool
	}{
		{"default when unset", nil, false},
		{"one hour", hours(1), false},
		{"two weeks", hours(336), false},
		{"zero", hours(0), true},
		{"over two weeks", hours(337), true},
	} {
		if err := checkWindow(test.in); (err != nil) != test.refused {
			t.Errorf("%s: got %v", test.name, err)
		}
	}
}
