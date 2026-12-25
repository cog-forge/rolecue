//go:build integration

package tests

import (
	"encoding/json"
	"strings"
	"testing"
)

// A recruitment session reads its posting's early stop run (migration 000100): nil is the default, -1 off.
// The run decides the stop on the server; the Candidate never sees it.
func TestARecruitmentSessionReadsItsPostingsEarlyStopRun(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, 2)
	for _, run := range []*int32{nil, int32Ptr(2), int32Ptr(-1)} {
		candidate, _, interview := s.timedRecruitment(svc, nil)
		s.exec(`UPDATE public.job_postings SET early_stop_run = $2
			WHERE id = (SELECT a.job_posting_id FROM public.interviews i JOIN public.applications a ON a.id = i.application_id WHERE i.id = $1)`,
			interview, run)
		session, err := svc.Get(ctx, candidate, "candidate", interview)
		if err != nil {
			t.Fatal(err)
		}
		if (run == nil) != (session.EarlyStopRun == nil) || (run != nil && *session.EarlyStopRun != *run) {
			t.Fatalf("posting run %v: session run = %v", deref(run), deref(session.EarlyStopRun))
		}
		body, err := json.Marshal(session)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(body), "early_stop") {
			t.Fatalf("the session sent to the Candidate names the early stop: %s", body)
		}
	}
}

func deref(v *int32) any {
	if v == nil {
		return nil
	}
	return *v
}

func int32Ptr(v int32) *int32 { return &v }
