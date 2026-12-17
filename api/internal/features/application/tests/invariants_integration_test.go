//go:build integration

package tests

import (
	"errors"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

// The database itself refuses an eligible Application without its interview deadline.
func TestEligibleApplicationNeedsADeadline(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	posting := s.posting(s.user("recruiter"), "open", slot(1))
	id := s.application(posting, s.user("candidate"))

	_, err := pool.Exec(ctx, `UPDATE public.applications SET status = 'interview_eligible' WHERE id = $1`, id)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23514" || pgErr.ConstraintName != "applications_eligible_deadline_check" {
		t.Fatalf("err = %v, want the eligible deadline check", err)
	}
}
