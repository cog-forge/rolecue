//go:build integration

package repository_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// interviews has no candidate column: the person comes from the application or the role profile.
func TestQuestionHealthCountsCandidates(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed %q: %v", sql, err)
		}
	}
	// add inserts a row under a new id and deletes it, newest first, when the test ends.
	add := func(table, columns, values string, args ...any) uuid.UUID {
		t.Helper()
		id := uuid.New()
		exec(`INSERT INTO public.`+table+` (id, `+columns+`) VALUES ($1, `+values+`)`, append([]any{id}, args...)...)
		t.Cleanup(func() {
			if _, err := pool.Exec(context.Background(), `DELETE FROM public.`+table+` WHERE id = $1`, id); err != nil {
				t.Errorf("clean up %s: %v", table, err)
			}
		})
		return id
	}
	user := func(role string) uuid.UUID {
		return add("users", "name, email, role, email_verified, company_name", "'T', $2, $3, true, 'Co'",
			"health-"+uuid.NewString()+"@example.test", role)
	}

	recruiter := user("recruiter")
	jd := add("job_descriptions", "raw_text", "'JD'")
	posting := add("job_postings", "status, jd_id, recruiter_id, title", "'open', $2, $3, 'T'", jd, recruiter)
	bank := add("reusable_questions", "owner_id, content, normalized_hash, number", "$2, 'Q', $3, 1", recruiter, strings.Repeat("a", 64))
	question := add("core_questions", "jd_id, content, source_bank_question_id", "$2, 'Q', $3", jd, bank)
	score := func(interview uuid.UUID) {
		t.Helper()
		exec(`INSERT INTO public.interview_questions (interview_id, position, core_question_id, score) VALUES ($1, 1, $2, 50)`, interview, question)
		t.Cleanup(func() {
			_, _ = pool.Exec(context.Background(), `DELETE FROM public.interview_questions WHERE interview_id = $1`, interview)
		})
	}
	for range 5 {
		application := add("applications", "job_posting_id, candidate_id, status", "$2, $3, 'interviewed'", posting, user("candidate"))
		score(add("interviews", "type, application_id, completed_at, evaluation_status", "'recruitment', $2, now(), 'completed'", application))
	}
	profile := add("role_profiles", "jd_id, candidate_id, title", "$2, $3, 'T'", add("job_descriptions", "raw_text", "'JD'"), user("candidate"))
	score(add("interviews", "type, role_profile_id, completed_at, evaluation_status", "'practice', $2, now(), 'completed'", profile))

	repo := repository.NewRepository(pool)
	health, err := repo.AnonymizedQuestionHealth(ctx, posting)
	if err != nil {
		t.Fatal(err)
	}
	if len(health) != 1 || health[0].SampleCount != 5 || health[0].AvgScore == nil || *health[0].AvgScore != 50 {
		t.Errorf("posting health = %+v, want one question answered by the 5 applicants", health)
	}
	calibration, err := repo.ReusableBankCalibrationRaw(ctx, recruiter)
	if err != nil {
		t.Fatal(err)
	}
	if len(calibration) != 1 || calibration[0].CandidateCount != 6 || calibration[0].ScoredCandidateCount != 6 {
		t.Errorf("bank calibration = %+v, want 5 applicants and 1 practising candidate", calibration)
	}
}
