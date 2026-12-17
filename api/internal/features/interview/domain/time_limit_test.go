package domain

import (
	"testing"
	"time"
)

func TestDeadlineStartsWithTheFirstQuestion(t *testing.T) {
	asked := time.Date(2026, 12, 7, 9, 0, 0, 0, time.FixedZone("ICT", 7*3600))
	limit, zero, negative := int32(30), int32(0), int32(-1)
	cases := []struct {
		name  string
		limit *int32
		asked *time.Time
		want  *time.Time
	}{
		{"no limit", nil, &asked, nil},
		{"zero limit", &zero, &asked, nil},
		{"negative limit", &negative, &asked, nil},
		{"no question delivered yet", &limit, nil, nil},
		{"limit after the first question", &limit, &asked, ptr(asked.Add(30 * time.Minute).UTC())},
	}
	for _, c := range cases {
		got := Deadline(c.limit, c.asked)
		switch {
		case c.want == nil && got != nil:
			t.Errorf("%s: deadline %v, want none", c.name, *got)
		case c.want != nil && (got == nil || !got.Equal(*c.want) || got.Location() != time.UTC):
			t.Errorf("%s: deadline %v, want %v in UTC", c.name, got, *c.want)
		}
	}
}

func TestTimeUpAtAndAfterTheDeadline(t *testing.T) {
	deadline := time.Date(2026, 12, 7, 9, 30, 0, 0, time.UTC)
	cases := []struct {
		name     string
		deadline *time.Time
		now      time.Time
		want     bool
	}{
		{"no deadline", nil, deadline.Add(time.Hour), false},
		{"before", &deadline, deadline.Add(-time.Second), false},
		{"exactly at", &deadline, deadline, true},
		{"after", &deadline, deadline.Add(time.Second), true},
	}
	for _, c := range cases {
		if got := TimeUp(c.deadline, c.now); got != c.want {
			t.Errorf("%s: TimeUp = %v, want %v", c.name, got, c.want)
		}
	}
}

func ptr[T any](v T) *T { return &v }

// A recruitment session must be completed before interview_deadline, so its own deadline never passes it.
func TestSessionDeadlineStaysInsideTheInterviewWindow(t *testing.T) {
	asked := time.Date(2026, 12, 7, 9, 0, 0, 0, time.UTC)
	limit := int32(30)
	cases := []struct {
		name   string
		limit  *int32
		window *time.Time
		want   *time.Time
	}{
		{"practice has no window", &limit, nil, ptr(asked.Add(30 * time.Minute))},
		{"window far away", &limit, ptr(asked.Add(24 * time.Hour)), ptr(asked.Add(30 * time.Minute))},
		{"window closes first", &limit, ptr(asked.Add(10 * time.Minute)), ptr(asked.Add(8 * time.Minute))},
		{"no duration runs to the window", nil, ptr(asked.Add(time.Hour)), ptr(asked.Add(58 * time.Minute))},
		{"started inside the margin", &limit, ptr(asked.Add(time.Minute)), ptr(asked.Add(time.Minute))},
	}
	for _, c := range cases {
		got := SessionDeadline(c.limit, &asked, c.window)
		if got == nil || !got.Equal(*c.want) {
			t.Errorf("%s: deadline %v, want %v", c.name, got, *c.want)
		}
	}
	if got := SessionDeadline(&limit, nil, ptr(asked)); got != nil {
		t.Errorf("before the first question: %v, want none", *got)
	}
}
