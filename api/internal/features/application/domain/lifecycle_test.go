package domain

import (
	"testing"
	"time"
)

func TestInterviewStatusIsInProgressUntilCompleted(t *testing.T) {
	completed := time.Date(2026, 10, 1, 9, 0, 0, 0, time.UTC)
	if got := InterviewStatus(nil, "pending"); got != "in_progress" {
		t.Fatalf("started session = %q, want in_progress", got)
	}
	if got := InterviewStatus(&completed, "completed"); got != "completed" {
		t.Fatalf("completed session = %q, want completed", got)
	}
	if got := InterviewStatus(&completed, "failed"); got != "failed" {
		t.Fatalf("failed evaluation = %q, want failed", got)
	}
}

func TestCanDecideOpensAtTheLatestDeadline(t *testing.T) {
	opens := time.Date(2026, 10, 2, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name   string
		status ApplicationStatus
		opens  *time.Time
		now    time.Time
		want   bool
	}{
		{"before the window opens", StatusInterviewed, &opens, opens.Add(-time.Second), false},
		{"exactly when the window opens", StatusInterviewed, &opens, opens, true},
		{"after the window opens", StatusInterviewed, &opens, opens.Add(time.Hour), true},
		{"no deadline at all", StatusInterviewed, nil, opens, false},
		{"not interviewed yet", StatusInterviewEligible, &opens, opens.Add(time.Hour), false},
		{"already decided", StatusApproved, &opens, opens.Add(time.Hour), false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := CanDecide(tc.status, tc.opens, false, tc.now); got != tc.want {
				t.Fatalf("CanDecide = %v, want %v", got, tc.want)
			}
		})
	}
}

// Once every interview of the posting is settled the gate opens at once, without waiting for the
// latest 24-hour deadline.
func TestCanDecideOpensEarlyWhenEveryInterviewIsSettled(t *testing.T) {
	opens := time.Date(2026, 10, 2, 12, 0, 0, 0, time.UTC)
	before := opens.Add(-23 * time.Hour)
	cases := []struct {
		name    string
		status  ApplicationStatus
		opens   *time.Time
		settled bool
		want    bool
	}{
		{"settled before the deadline", StatusInterviewed, &opens, true, true},
		{"settled without any recorded deadline", StatusInterviewed, nil, true, true},
		{"not settled before the deadline", StatusInterviewed, &opens, false, false},
		{"settled but not interviewed", StatusInterviewEligible, &opens, true, false},
		{"settled but already decided", StatusApproved, &opens, true, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := CanDecide(tc.status, tc.opens, tc.settled, before); got != tc.want {
				t.Fatalf("CanDecide = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestInterviewsSettledNeedsClosedIntakeAndNobodyAwaitingAnInterview(t *testing.T) {
	cases := []struct {
		name     string
		posting  string
		awaiting int64
		want     bool
	}{
		{"intake closed, nobody waiting", "intake_closed", 0, true},
		{"posting closed, nobody waiting", "closed", 0, true},
		{"intake closed, one interview still due", "intake_closed", 1, false},
		{"still open: another CV may be approved", "open", 0, false},
		{"pending posting", "pending", 0, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := InterviewsSettled(tc.posting, tc.awaiting); got != tc.want {
				t.Fatalf("InterviewsSettled(%q, %d) = %v, want %v", tc.posting, tc.awaiting, got, tc.want)
			}
		})
	}
}

func TestExpiredForRejectionBoundaryAndInterviewState(t *testing.T) {
	deadline := time.Date(2026, 10, 1, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name      string
		status    ApplicationStatus
		deadline  *time.Time
		completed bool
		now       time.Time
		want      bool
	}{
		{"before the deadline", StatusInterviewEligible, &deadline, false, deadline.Add(-time.Second), false},
		{"exactly at the deadline is not yet expired", StatusInterviewEligible, &deadline, false, deadline, false},
		{"after the deadline, no interview", StatusInterviewEligible, &deadline, false, deadline.Add(time.Second), true},
		{"after the deadline, started with nothing answered", StatusInterviewEligible, &deadline, false, deadline.Add(time.Hour), true},
		{"after the deadline, interview completed", StatusInterviewEligible, &deadline, true, deadline.Add(time.Hour), false},
		{"after the deadline, interviewed", StatusInterviewed, &deadline, true, deadline.Add(time.Hour), false},
		{"after the deadline, pending CV", StatusPending, &deadline, false, deadline.Add(time.Hour), false},
		{"after the deadline, already rejected", StatusRejected, &deadline, false, deadline.Add(time.Hour), false},
		{"no deadline recorded", StatusInterviewEligible, nil, false, deadline.Add(time.Hour), false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ExpiredForRejection(tc.status, tc.deadline, tc.completed, tc.now); got != tc.want {
				t.Fatalf("ExpiredForRejection = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestDecisionValidityAndStatus(t *testing.T) {
	if !ValidDecision(DecisionApprove) || !ValidDecision(DecisionReject) {
		t.Fatal("approve and reject must be valid decisions")
	}
	if ValidDecision("") || ValidDecision("maybe") {
		t.Fatal("empty and unknown decisions must be invalid")
	}
	if DecisionApprove.Status() != StatusApproved || DecisionReject.Status() != StatusRejected {
		t.Fatal("decisions must map to approved and rejected")
	}
}
