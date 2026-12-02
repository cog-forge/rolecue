//go:build integration

package tests

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func TestRoleProfileStuckAnalysisIsReclaimed(t *testing.T) {
	env := newRoleProfileEnv(t)
	owner := insertFixtureUser(t, env, "candidate")
	other := insertFixtureUser(t, env, "candidate")
	draft := createTransitionDraft(t, env, owner)

	claimed, err := env.repo.ClaimAnalysis(env.ctx, owner, draft.ID)
	if err != nil || claimed.Status != domain.Analyzing {
		t.Fatalf("first claim: status=%q, err=%v", claimed.Status, err)
	}
	firstClaim := readTransitionRows(t, env, draft)
	_, err = env.repo.ClaimAnalysis(env.ctx, other, draft.ID)
	wantCode(t, err, apperror.CodeJDNotFound)
	requireTransitionProfile(t, env, owner, claimed)
	if after := readTransitionRows(t, env, draft); !reflect.DeepEqual(after, firstClaim) {
		t.Fatal("foreign claim changed the analyzing profile's rows")
	}

	// The original worker stops after claiming without releasing or completing the analysis.
	reclaimed, err := env.repo.ClaimAnalysis(env.ctx, owner, draft.ID)
	if err != nil || !reflect.DeepEqual(reclaimed, claimed) {
		t.Fatalf("takeover: status=%q, err=%v, want the same analyzing profile", reclaimed.Status, err)
	}
	if after := readTransitionRows(t, env, draft); after.profile == firstClaim.profile {
		t.Fatal("takeover did not write a new analyzing row version")
	}

	review := domain.RoleReview{
		Title:          "Backend Engineer",
		RefinementNote: "Focus on PostgreSQL",
		Requirements:   []domain.RoleRequirement{{Name: "PostgreSQL", Target: "Design schemas", Kind: "technology"}},
	}
	completed, err := env.repo.CompleteAnalysis(env.ctx, owner, draft.ID, review)
	if err != nil || completed.Status != domain.Review || !reflect.DeepEqual(completed.RoleReview, review) {
		t.Fatalf("complete reclaimed analysis: status=%q, requirements=%d, err=%v", completed.Status, len(completed.Requirements), err)
	}
	requireTransitionProfile(t, env, owner, completed)
	beforeReviewClaim := readTransitionRows(t, env, draft)
	if len(beforeReviewClaim.requirements) != 1 {
		t.Fatalf("completed analysis persisted %d requirements, want 1", len(beforeReviewClaim.requirements))
	}

	replayed, err := env.repo.ClaimAnalysis(env.ctx, owner, draft.ID)
	if err != nil || !reflect.DeepEqual(replayed, completed) {
		t.Fatalf("claim in review: status=%q, err=%v, want the unchanged review", replayed.Status, err)
	}
	if after := readTransitionRows(t, env, draft); !reflect.DeepEqual(after, beforeReviewClaim) {
		t.Fatal("claim in review wrote to the profile, JD, requirements or roadmap")
	}

	confirmed, err := env.repo.ConfirmProfile(env.ctx, owner, draft.ID)
	if err != nil || confirmed.Status != domain.Confirmed {
		t.Fatalf("confirm profile: status=%q, err=%v", confirmed.Status, err)
	}
	_, err = env.repo.ClaimAnalysis(env.ctx, owner, draft.ID)
	wantCode(t, err, apperror.CodeRoleConflict)
	requireTransitionProfile(t, env, owner, confirmed)
}

func TestRoleProfileDraftCanBeDeletedByItsOwner(t *testing.T) {
	env := newRoleProfileEnv(t)
	owner := insertFixtureUser(t, env, "candidate")
	other := insertFixtureUser(t, env, "candidate")
	draft := createTransitionDraft(t, env, owner)
	otherDraft := createTransitionDraft(t, env, other)
	otherBefore := readTransitionRows(t, env, otherDraft)

	if err := env.app.Delete(env.ctx, owner, "candidate", draft.ID); err != nil {
		t.Fatal("delete owned draft", err)
	}
	requireTransitionRowsDeleted(t, env, draft)
	wantCode(t, env.app.Delete(env.ctx, owner, "candidate", draft.ID), apperror.CodeJDNotFound)
	requireTransitionProfile(t, env, other, otherDraft)
	if after := readTransitionRows(t, env, otherDraft); !reflect.DeepEqual(after, otherBefore) {
		t.Fatal("deleting the owner's draft changed another user's rows")
	}
}

func TestRoleProfileReviewCanBeDeletedByItsOwner(t *testing.T) {
	env := newRoleProfileEnv(t)
	owner := insertFixtureUser(t, env, "candidate")
	other := insertFixtureUser(t, env, "candidate")
	draft := createTransitionDraft(t, env, owner)
	review, err := env.app.Analyze(env.ctx, owner, "candidate", draft.ID)
	if err != nil || review.Status != domain.Review || len(review.Requirements) == 0 {
		t.Fatalf("analyze profile: status=%q, requirements=%d, err=%v", review.Status, len(review.Requirements), err)
	}
	before := readTransitionRows(t, env, review)
	if len(before.requirements) != len(review.Requirements) || before.roadmap == "" {
		t.Fatal("review fixture is missing requirements or its roadmap")
	}

	wantCode(t, env.app.Delete(env.ctx, other, "candidate", review.ID), apperror.CodeJDNotFound)
	requireTransitionProfile(t, env, owner, review)
	if after := readTransitionRows(t, env, review); !reflect.DeepEqual(after, before) {
		t.Fatal("foreign delete changed the review's rows")
	}

	if err := env.app.Delete(env.ctx, owner, "candidate", review.ID); err != nil {
		t.Fatal("delete owned review", err)
	}
	requireTransitionRowsDeleted(t, env, review)
	wantCode(t, env.app.Delete(env.ctx, owner, "candidate", review.ID), apperror.CodeJDNotFound)
}

func createTransitionDraft(t *testing.T, env roleProfileEnv, owner uuid.UUID) domain.RoleProfile {
	t.Helper()
	raw := strings.Repeat("Senior backend engineer using Go, concurrency, caching and PostgreSQL. ", 4)
	profile, err := env.app.Create(env.ctx, owner, "candidate", raw)
	if err != nil {
		t.Fatal("create draft", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		// Remove only fixture rows even if the tested delete fails or the profile is still analyzing.
		batch := &pgx.Batch{}
		batch.Queue(`DELETE FROM roadmaps WHERE role_profile_id=$1`, profile.ID)
		batch.Queue(`DELETE FROM role_profiles WHERE id=$1 AND candidate_id=$2`, profile.ID, owner)
		batch.Queue(`DELETE FROM core_questions WHERE jd_id=$1`, profile.JDID)
		batch.Queue(`DELETE FROM requirements WHERE jd_id=$1`, profile.JDID)
		batch.Queue(`DELETE FROM job_descriptions WHERE id=$1`, profile.JDID)
		if err := env.pool.SendBatch(ctx, batch).Close(); err != nil {
			t.Error("clean up transition fixture", err)
		}
	})
	if profile.Status != domain.Draft || profile.RawText != raw {
		t.Fatalf("draft fixture: status=%q, stored JD text matches=%t", profile.Status, profile.RawText == raw)
	}
	rows := readTransitionRows(t, env, profile)
	if rows.profile == "" || rows.jd == "" || rows.roadmap == "" || len(rows.requirements) != 0 {
		t.Fatal("draft fixture must have a profile, JD and roadmap with no requirements")
	}
	return profile
}

// xmin is the transaction that wrote a row version. A SELECT FOR UPDATE can lock the
// profile without changing xmin, so this distinguishes a review read from a no-op UPDATE.
type transitionRows struct {
	profile      string
	jd           string
	roadmap      string
	requirements []string
}

func readTransitionRows(t *testing.T, env roleProfileEnv, profile domain.RoleProfile) transitionRows {
	t.Helper()
	var rows transitionRows
	err := env.pool.QueryRow(env.ctx, `
		SELECT
			COALESCE((SELECT xmin::text FROM role_profiles WHERE id=$1), ''),
			COALESCE((SELECT xmin::text FROM job_descriptions WHERE id=$2), ''),
			COALESCE((SELECT xmin::text FROM roadmaps WHERE role_profile_id=$1), ''),
			ARRAY(SELECT id::text || ':' || xmin::text FROM requirements WHERE jd_id=$2 ORDER BY id)
	`, profile.ID, profile.JDID).Scan(&rows.profile, &rows.jd, &rows.roadmap, &rows.requirements)
	if err != nil {
		t.Fatal("read transition rows", err)
	}
	return rows
}

func requireTransitionProfile(t *testing.T, env roleProfileEnv, owner uuid.UUID, want domain.RoleProfile) {
	t.Helper()
	got, err := env.repo.GetProfile(env.ctx, owner, want.ID)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("read profile: status=%q, want unchanged %q profile, err=%v", got.Status, want.Status, err)
	}
}

func requireTransitionRowsDeleted(t *testing.T, env roleProfileEnv, profile domain.RoleProfile) {
	t.Helper()
	rows := readTransitionRows(t, env, profile)
	if rows.profile != "" || rows.jd != "" || rows.roadmap != "" || len(rows.requirements) != 0 {
		t.Fatalf("delete left rows: profile=%t, JD=%t, roadmap=%t, requirements=%d",
			rows.profile != "", rows.jd != "", rows.roadmap != "", len(rows.requirements))
	}
}
