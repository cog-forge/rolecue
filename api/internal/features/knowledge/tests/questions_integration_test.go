//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// recruitmentInterview adds an Application of a new Candidate to the posting and its interview.
func (e *env) recruitmentInterview(posting uuid.UUID) (application, interview uuid.UUID) {
	e.t.Helper()
	candidate := e.user("candidate")
	if err := e.pool.QueryRow(e.ctx, `INSERT INTO public.applications (job_posting_id, candidate_id) VALUES ($1, $2) RETURNING id`,
		posting, candidate).Scan(&application); err != nil {
		e.t.Fatal(err)
	}
	if err := e.pool.QueryRow(e.ctx, `INSERT INTO public.interviews (type, application_id) VALUES ('recruitment', $1) RETURNING id`,
		application).Scan(&interview); err != nil {
		e.t.Fatal(err)
	}
	e.t.Cleanup(func() {
		_, _ = e.pool.Exec(e.ctx, `DELETE FROM public.interviews WHERE id = $1`, interview)
		_, _ = e.pool.Exec(e.ctx, `DELETE FROM public.applications WHERE id = $1`, application)
	})
	return application, interview
}

func TestCandidateQuestions_OwnerSeesThemOthersDoNot(t *testing.T) {
	e := newEnv(t)
	r, other := e.user("recruiter"), e.user("recruiter")
	p := e.posting(r)
	doc := e.document(r, domain.StatusActive, 0)
	passage := e.passage(doc, 1, "Remote work", "Staff may work from home two days a week.", 1)
	application, interview := e.recruitmentInterview(p)
	e.exec(`INSERT INTO public.interview_reverse_exchanges (interview_id, seq, question, reply, reply_source, citations, replied_at)
		VALUES ($1, 1, 'Can I work remotely?', 'Staff may work from home two days a week.', 'grounded', $2::jsonb, now())`,
		interview, `["`+passage.String()+`"]`)
	e.exec(`INSERT INTO public.interview_reverse_exchanges (interview_id, seq, question, reply, reply_source, fixed_reason, replied_at)
		VALUES ($1, 2, 'Did I pass?', 'I don''t have that information. Please contact the recruiter, who can help.', 'fixed', 'redirect', now())`, interview)

	got, err := e.svc().CandidateQuestions(e.ctx, r, "recruiter", p, application)
	if err != nil || len(got) != 2 {
		t.Fatalf("questions %+v, %v", got, err)
	}
	if got[0].Question != "Can I work remotely?" || got[0].Source != "grounded" || len(got[0].Documents) != 1 || got[0].Documents[0] != "Doc" {
		t.Fatalf("first %+v", got[0])
	}
	if got[1].Source != "fixed" || got[1].FixedReason != "redirect" || len(got[1].Documents) != 0 {
		t.Fatalf("second %+v", got[1])
	}
	// Reading the Candidate's questions is audited like a transcript read.
	if n := e.count(`SELECT count(*) FROM public.recruiter_access_audit
		WHERE recruiter_id = $1 AND application_id = $2 AND interview_id = $3 AND action = 'transcript_view'`, r, application, interview); n != 1 {
		t.Fatalf("audit rows after the owner read = %d, want 1", n)
	}
	t.Cleanup(func() {
		_, _ = e.pool.Exec(e.ctx, `DELETE FROM public.recruiter_access_audit WHERE application_id = $1`, application)
	})
	if _, err := e.svc().CandidateQuestions(e.ctx, other, "recruiter", p, application); !apperror.IsCode(err, apperror.CodeApplicationNotFound) {
		t.Fatalf("another Recruiter: %v", err)
	}
	if _, err := e.svc().CandidateQuestions(e.ctx, r, "candidate", p, application); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Fatalf("a Candidate: %v", err)
	}
	empty, _ := e.recruitmentInterview(p)
	if got, err := e.svc().CandidateQuestions(e.ctx, r, "recruiter", p, empty); err != nil || len(got) != 0 {
		t.Fatalf("no phase: %+v, %v", got, err)
	}
}
