//go:build integration

// Package tests holds the opt-in database tests of the Recruiter overview. Every test runs inside one
// transaction that is rolled back, so nothing is left behind. They need a migrated PostgreSQL database:
//
//	cd api && set -a && . ../.env && set +a
//	go test -tags=integration ./internal/features/recruiteroverview/tests -count=1
package tests

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/repository"
	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/service"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func openTx(t *testing.T) (context.Context, pgx.Tx) {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set (load ../.env)")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("database not reachable: %v", err)
	}
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	return ctx, tx
}

type seeder struct {
	t   *testing.T
	ctx context.Context
	tx  pgx.Tx
}

func (s *seeder) exec(sql string, args ...any) {
	s.t.Helper()
	if _, err := s.tx.Exec(s.ctx, sql, args...); err != nil {
		s.t.Fatalf("seed %q: %v", sql, err)
	}
}

func (s *seeder) user(role string) uuid.UUID {
	s.t.Helper()
	id := uuid.New()
	var company *string
	if role == "recruiter" {
		c := "Overview Co"
		company = &c
	}
	s.exec(`INSERT INTO public.users (id, name, email, role, email_verified, company_name) VALUES ($1, $2, $3, $4, true, $5)`,
		id, "overview "+role, fmt.Sprintf("recruiter-overview-%s@example.test", id), role, company)
	return id
}

func (s *seeder) posting(recruiter uuid.UUID, status, title string) uuid.UUID {
	s.t.Helper()
	var level uuid.UUID
	if err := s.tx.QueryRow(s.ctx, `SELECT id FROM public.levels ORDER BY id LIMIT 1`).Scan(&level); err != nil {
		s.t.Fatalf("no seniority level seeded: %v", err)
	}
	jd := uuid.New()
	s.exec(`INSERT INTO public.job_descriptions (id, content_path, level_id) VALUES ($1, $2, $3)`, jd, "job-descriptions/"+jd.String()+".pdf", level)
	id := uuid.New()
	s.exec(`INSERT INTO public.job_postings (id, status, jd_id, recruiter_id, title) VALUES ($1, $2::public.job_posting_status, $3, $4, $5)`,
		id, status, jd, recruiter, title)
	return id
}

// application inserts an Application from a fresh Candidate, because a Candidate can apply to a posting once.
func (s *seeder) application(posting uuid.UUID, status string, createdAgo time.Duration) uuid.UUID {
	s.t.Helper()
	candidate := s.user("candidate")
	id := uuid.New()
	s.exec(`INSERT INTO public.applications (id, job_posting_id, status, candidate_id, created_at, interview_deadline)
		VALUES ($1, $2, $3::public.application_status, $4, now() - ($5 * interval '1 second'),
			CASE WHEN $3::text = 'interview_eligible' THEN now() + interval '1 day' END)`,
		id, posting, status, candidate, int64(createdAgo/time.Second))
	return id
}

func (s *seeder) interview(application uuid.UUID, score *int, completedAgo time.Duration) {
	s.t.Helper()
	s.exec(`INSERT INTO public.interviews (id, type, application_id, score, started_at, completed_at)
		VALUES ($1, 'recruitment', $2, $3, now() - ($4 * interval '1 second') - interval '10 minutes', now() - ($4 * interval '1 second'))`,
		uuid.New(), application, score, int64(completedAgo/time.Second))
}

const day = 24 * time.Hour

func TestOverviewIsScopedToTheCallerAndComparesTwoWindows(t *testing.T) {
	ctx, tx := openTx(t)
	s := &seeder{t: t, ctx: ctx, tx: tx}
	me, other := s.user("recruiter"), s.user("recruiter")

	busy := s.posting(me, "open", "Backend Engineer")
	quiet := s.posting(me, "intake_closed", "QA Engineer")
	s.posting(me, "pending", "Draft Role")
	foreign := s.posting(other, "open", "Somebody else's role")

	// This window (30 days): 3 on the busy posting, 1 on the quiet one. Previous: 1 on busy.
	a1 := s.application(busy, "interviewed", 2*day)
	a2 := s.application(busy, "pending", 3*day)
	s.application(busy, "rejected", 5*day)
	s.application(quiet, "approved", 9*day)
	s.application(busy, "interview_eligible", 40*day)
	// Someone else's applications must not leak in.
	s.application(foreign, "pending", 1*day)

	score80, score60, score90 := 80, 60, 90
	s.interview(a1, &score80, 1*day)
	s.interview(a2, nil, 2*day)
	prev := s.application(busy, "interviewed", 45*day)
	s.interview(prev, &score60, 40*day)
	s.interview(s.application(foreign, "interviewed", 1*day), &score90, 1*day)

	svc, err := service.New(repository.NewRepositoryTx(tx))
	if err != nil {
		t.Fatal(err)
	}
	out, err := svc.Get(ctx, me, "recruiter", 30)
	if err != nil {
		t.Fatal(err)
	}

	if out.Applications.ReceivedInWindow != 4 || out.Applications.ReceivedInPreviousWindow != 2 {
		t.Fatalf("received = %d now / %d before, want 4 / 2", out.Applications.ReceivedInWindow, out.Applications.ReceivedInPreviousWindow)
	}
	if out.Applications.Pending != 1 || out.Applications.Interviewed != 2 || out.Applications.Approved != 1 || out.Applications.Rejected != 1 || out.Applications.InterviewEligible != 1 {
		t.Fatalf("pipeline = %+v", out.Applications)
	}
	if out.Interviews.CompletedInWindow != 2 || out.Interviews.CompletedInPreviousWindow != 1 {
		t.Fatalf("interviews = %+v", out.Interviews)
	}
	if out.Interviews.AverageScore == nil || *out.Interviews.AverageScore != 80 {
		t.Fatalf("average score = %v, want 80 (an interview without a score is ignored)", out.Interviews.AverageScore)
	}
	if out.Interviews.PreviousAverageScore == nil || *out.Interviews.PreviousAverageScore != 60 {
		t.Fatalf("previous average score = %v, want 60", out.Interviews.PreviousAverageScore)
	}
	if out.Postings.Total != 3 || out.Postings.Open != 1 || out.Postings.IntakeClosed != 1 {
		t.Fatalf("postings = %+v", out.Postings)
	}
	if len(out.TopPostings) != 2 || out.TopPostings[0].ID != busy || out.TopPostings[0].Applications != 3 || out.TopPostings[0].PreviousApplications != 2 || out.TopPostings[1].ID != quiet {
		t.Fatalf("top postings = %+v", out.TopPostings)
	}

	if out.Activity.BucketDays != 1 || len(out.Activity.Buckets) != 30 {
		t.Fatalf("activity shape = %d-day x %d", out.Activity.BucketDays, len(out.Activity.Buckets))
	}
	var apps, interviews, prevApps, prevInterviews int64
	for _, b := range out.Activity.Buckets {
		apps += b.Applications
		interviews += b.Interviews
		prevApps += b.PreviousApplications
		prevInterviews += b.PreviousInterviews
	}
	if apps != 4 || interviews != 2 || prevApps != 2 || prevInterviews != 1 {
		t.Fatalf("activity totals = %d/%d now, %d/%d before", apps, interviews, prevApps, prevInterviews)
	}
}

func TestAWindowWithNoScoresHasNoAverage(t *testing.T) {
	ctx, tx := openTx(t)
	s := &seeder{t: t, ctx: ctx, tx: tx}
	me := s.user("recruiter")
	posting := s.posting(me, "open", "Role")
	s.interview(s.application(posting, "interviewed", 2*day), nil, 1*day)

	out, err := mustService(t, tx).Get(ctx, me, "recruiter", 7)
	if err != nil {
		t.Fatal(err)
	}
	if out.Interviews.CompletedInWindow != 1 || out.Interviews.AverageScore != nil {
		t.Fatalf("interviews = %+v, want one completed interview and no average", out.Interviews)
	}
}

func TestARecruiterWithNothingGetsZerosNotErrors(t *testing.T) {
	ctx, tx := openTx(t)
	s := &seeder{t: t, ctx: ctx, tx: tx}
	me := s.user("recruiter")
	for _, days := range []int{7, 30, 90} {
		out, err := mustService(t, tx).Get(ctx, me, "recruiter", days)
		if err != nil {
			t.Fatalf("days %d: %v", days, err)
		}
		want := (days + 0) // 1-day buckets
		if days == 90 {
			want = 13 // 7-day buckets, the last one shorter
		}
		if len(out.Activity.Buckets) != want || len(out.TopPostings) != 0 || out.Applications.ReceivedInWindow != 0 || out.Postings.Total != 0 {
			t.Fatalf("days %d: %+v", days, out)
		}
	}
}

func mustService(t *testing.T, tx pgx.Tx) *service.Service {
	t.Helper()
	svc, err := service.New(repository.NewRepositoryTx(tx))
	if err != nil {
		t.Fatal(err)
	}
	return svc
}

var _ = domain.DefaultWindowDays
