//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/google/uuid"
)

// KAN-414: the explanation a recruiter approved for a Bank question is snapshotted with it. A later Bank edit does
// not reach the posting, and new wording in the posting drops it with the link to the Bank question.
func TestImportSnapshotsTheClarificationAndAPostingEditDropsIt(t *testing.T) {
	ctx, pool := openPool(t, time.Minute)
	s := newSeed(t, ctx, pool)
	defer s.cleanup()
	f := newGradingFixture(t, ctx, s)

	with, without := uuid.New(), uuid.New()
	for id, row := range map[uuid.UUID]struct{ content, clarification string }{
		with:    {"Explain how an index speeds up a query?", "We ask what an index is for, not how to build one."},
		without: {"Explain what a deadlock is?", ""},
	} {
		s.exec(`INSERT INTO public.reusable_questions (id, owner_id, content, normalized_hash, rubric_id, expected_answer, clarification)
			VALUES ($1, $2, $3, $4, $5, 'Key points of a strong answer.', NULLIF($6, ''))`,
			id, f.recruiter, row.content, questiontext.NormalizedHash(row.content), f.rubric, row.clarification)
		s.later(`DELETE FROM public.reusable_questions WHERE id = $1`, id)
	}
	result, err := f.bank.ImportFromBank(ctx, f.recruiter, f.posting, []uuid.UUID{with, without})
	if err != nil || result.Imported != 2 {
		t.Fatalf("import: %v %+v", err, result)
	}
	snapshot := func(bankID uuid.UUID) (clarification *string, linked bool) {
		if err := pool.QueryRow(ctx, `SELECT clarification, source_bank_question_id IS NOT NULL FROM public.core_questions
			WHERE jd_id = $1 AND source_bank_question_id IS NOT DISTINCT FROM $2`, f.jd, bankID).Scan(&clarification, &linked); err != nil {
			t.Fatalf("read snapshot: %v", err)
		}
		return clarification, linked
	}
	if got, _ := snapshot(with); got == nil || *got != "We ask what an index is for, not how to build one." {
		t.Fatalf("snapshot = %v", got)
	}
	if got, _ := snapshot(without); got != nil {
		t.Fatalf("a question without an explanation got %q", *got)
	}

	// A Bank edit after the import does not reach the posting.
	s.exec(`UPDATE public.reusable_questions SET clarification = 'A different explanation.' WHERE id = $1`, with)
	if got, _ := snapshot(with); got == nil || *got != "We ask what an index is for, not how to build one." {
		t.Fatalf("a Bank edit changed the posting's snapshot: %v", got)
	}

	// New wording in the posting drops the explanation together with the link to the Bank question.
	var coreID uuid.UUID
	var revision string
	for _, q := range result.Questions {
		if q.Content == "Explain how an index speeds up a query?" {
			coreID, revision = q.ID, q.Revision
		}
	}
	content := "Explain what an index does for a database query?"
	if _, err := f.bank.WriteQuestion(ctx, f.recruiter, f.posting, &coreID, domain.QuestionPatch{Content: &content, PreviousRevision: revision}); err != nil {
		t.Fatalf("edit: %v", err)
	}
	var cleared *string
	var linked bool
	if err := pool.QueryRow(ctx, `SELECT clarification, source_bank_question_id IS NOT NULL FROM public.core_questions WHERE id = $1`, coreID).Scan(&cleared, &linked); err != nil {
		t.Fatal(err)
	}
	if cleared != nil || linked {
		t.Fatalf("after new wording: clarification = %v, linked = %v", cleared, linked)
	}
}
