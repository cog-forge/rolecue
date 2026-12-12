//go:build integration

package tests

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/repository"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/service"
	"github.com/google/uuid"
)

// KAN-412: saving a posting question to the Bank offers its own difficulty, unless the save names one for all.
func TestSaveToBankPreviewKeepsThePostingDifficulty(t *testing.T) {
	ctx, pool := openPool(t)
	owner := seedUser(t, ctx, pool, "recruiter")
	rubricID, _ := seedRecruiterRubric(t, ctx, pool, owner)
	jd, posting, question := uuid.New(), uuid.New(), uuid.New()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed %q: %v", sql, err)
		}
	}
	exec(`INSERT INTO public.job_descriptions (id, content_path) VALUES ($1, 'rb/difficulty')`, jd)
	exec(`INSERT INTO public.job_postings (id, jd_id, recruiter_id, title) VALUES ($1, $2, $3, 'rb difficulty')`, posting, jd, owner)
	exec(`INSERT INTO public.core_questions (id, jd_id, content, rubric_id, expected_answer, difficulty)
		VALUES ($1, $2, $3, $4, 'Key points of a strong answer.', 'hard')`, question, jd, "Design a sharded rate limiter for "+question.String()+"?", rubricID)
	t.Cleanup(func() {
		for _, sql := range []string{`DELETE FROM public.core_questions WHERE jd_id = $1`, `DELETE FROM public.job_postings WHERE jd_id = $1`, `DELETE FROM public.job_descriptions WHERE id = $1`} {
			_, _ = pool.Exec(context.Background(), sql, jd)
		}
	})
	svc := service.NewService(repository.NewRepository(pool))
	for name, tc := range map[string]struct {
		input *string
		want  string
	}{"own step": {nil, "hard"}, "save-wide step": {strPtr("easy"), "easy"}} {
		t.Run(name, func(t *testing.T) {
			preview, err := svc.BulkSavePreview(ctx, owner, "recruiter", domain.BulkSavePreviewInput{PostingID: posting, CoreQuestionIDs: []uuid.UUID{question}, Difficulty: tc.input})
			if err != nil {
				t.Fatal(err)
			}
			if len(preview.Items) != 1 || preview.Items[0].Difficulty == nil || *preview.Items[0].Difficulty != tc.want {
				t.Fatalf("preview = %+v, want difficulty %s", preview.Items, tc.want)
			}
		})
	}
}
