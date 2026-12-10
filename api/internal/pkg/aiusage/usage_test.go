package aiusage

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestStatusFor(t *testing.T) {
	q := []Quantity{Count(InputTokens, 1)}
	boom := errors.New("x")
	for name, c := range map[string]struct {
		in   Result
		want Status
	}{
		"usage":                 {Result{Quantities: q}, StatusSucceeded},
		"only zero quantities":  {Result{Quantities: []Quantity{Count(VideoSeconds, 0), Count(InputTokens, 0)}}, StatusMissingUsage},
		"usage, rejected reply": {Result{Quantities: q, Err: boom}, StatusSucceeded},
		"429":                   {Result{Err: boom, HTTPStatus: 429}, StatusFailed},
		"401":                   {Result{Err: boom, HTTPStatus: 401}, StatusFailed},
		"408":                   {Result{Err: boom, HTTPStatus: 408}, StatusUnknown},
		"503":                   {Result{Err: boom, HTTPStatus: 503}, StatusUnknown},
		"timeout":               {Result{Err: context.DeadlineExceeded}, StatusUnknown},
		"no usage":              {Result{}, StatusMissingUsage},
	} {
		if got := StatusFor(c.in); got != c.want {
			t.Errorf("%s: %s, want %s", name, got, c.want)
		}
	}
}

func TestQuantities(t *testing.T) {
	if q := Count(OutputTokens, 12); q.Thousandths != 12000 || q.Meter != OutputTokens {
		t.Errorf("count: %+v", q)
	}
	if q := Count(OutputTokens, -1); q.Thousandths != 0 {
		t.Errorf("negative count: %+v", q)
	}
	if q := Duration(AudioSeconds, 12500*time.Millisecond); q.Thousandths != 12500 {
		t.Errorf("duration: %+v", q)
	}
	if q := Duration(AudioSeconds, -time.Second); q.Thousandths != 0 {
		t.Errorf("negative duration: %+v", q)
	}
}
