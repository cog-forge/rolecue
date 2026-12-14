package bizsettings

import "testing"

func TestClarificationCapsHaveDefaultsAndBounds(t *testing.T) {
	v := Defaults(nil)
	if v.ClarificationsPerQuestion != 2 || v.ClarificationsPerSession != 8 {
		t.Fatalf("defaults = %d / %d", v.ClarificationsPerQuestion, v.ClarificationsPerSession)
	}
	if err := v.Validate(); err != nil {
		t.Fatal(err)
	}
	for name, mutate := range map[string]func(*Values){
		"per question -1": func(v *Values) { v.ClarificationsPerQuestion = -1 },
		"per question 6":  func(v *Values) { v.ClarificationsPerQuestion = 6 },
		"per session -1":  func(v *Values) { v.ClarificationsPerSession = -1 },
		"per session 51":  func(v *Values) { v.ClarificationsPerSession = 51 },
	} {
		bad := Defaults(nil)
		mutate(&bad)
		if bad.Validate() == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	// 0 is a real value: it switches model rephrasing off.
	off := Defaults(nil)
	off.ClarificationsPerQuestion, off.ClarificationsPerSession = 0, 0
	if err := off.Validate(); err != nil {
		t.Fatal(err)
	}
}
