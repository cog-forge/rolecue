package domain

import (
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// The interview asks the target, or the whole bank when the bank is smaller or there is no target.
func TestInterviewQuestionCount(t *testing.T) {
	target := int32(8)
	if got := InterviewQuestionCount(0, nil); got != 0 {
		t.Errorf("nothing known = %d, want 0", got)
	}
	if got := InterviewQuestionCount(0, &target); got != 8 {
		t.Errorf("target only = %d, want 8", got)
	}
	if got := InterviewQuestionCount(5, &target); got != 5 {
		t.Errorf("small bank = %d, want the bank, 5", got)
	}
	if got := InterviewQuestionCount(12, &target); got != 8 {
		t.Errorf("large bank = %d, want the target, 8", got)
	}
}

// The run is bounded by the bank as it stands: the largest bank before one exists, the core question count
// after. -1 (off) and no run at all are always accepted.
func TestCheckEarlyStopRun(t *testing.T) {
	ptr := func(v int32) *int32 { return &v }
	cases := []struct {
		name  string
		run   *int32
		count int64
		max   int // 0: accepted
	}{
		{"no run uses the default", nil, 0, 0},
		{"off is accepted", ptr(EarlyStopDisabled), 4, 0},
		{"a run within the bank", ptr(4), 4, 0},
		{"a run longer than the bank", ptr(5), 4, 4},
		{"before the bank any run to 100", ptr(100), 0, 0},
		{"before the bank 101 is too long", ptr(101), 0, MaxQuestionBankSize},
		{"zero is refused", ptr(0), 8, 8},
		{"below -1 is refused", ptr(-2), 8, 8},
	}
	for _, c := range cases {
		err := CheckEarlyStopRun(c.run, c.count)
		if c.max == 0 {
			if err != nil {
				t.Errorf("%s: CheckEarlyStopRun = %v, want accepted", c.name, err)
			}
			continue
		}
		var app *apperror.AppError
		if !errors.As(err, &app) || app.Code != apperror.CodeJobPostingEarlyStopRun {
			t.Fatalf("%s: CheckEarlyStopRun = %v, want %s", c.name, err, apperror.CodeJobPostingEarlyStopRun)
		}
		fields := apperror.FieldsOf(err)
		if len(fields) != 1 || fields[0].Field != "early_stop_run" || fields[0].Params["max"] != c.max {
			t.Errorf("%s: fields = %+v, want early_stop_run max %d", c.name, fields, c.max)
		}
	}
}
