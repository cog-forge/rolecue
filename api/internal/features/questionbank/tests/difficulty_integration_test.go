//go:build integration

package tests

import (
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
)

// KAN-412: every core question has a difficulty; a writer that names none gets medium, and only the three
// steps are accepted.
func TestCoreQuestionDifficultyDefaultsToMediumAndIsChecked(t *testing.T) {
	ctx, pool := openPool(t, time.Minute)
	s := newSeed(t, ctx, pool)
	defer s.cleanup()
	jd, _ := s.jdWithPosting(s.level("qb-"+s.tag, "d"), s.user("recruiter"), false)
	var difficulty string
	if err := pool.QueryRow(ctx, `INSERT INTO public.core_questions (jd_id, content) VALUES ($1, 'Old question?') RETURNING difficulty`, jd).Scan(&difficulty); err != nil {
		t.Fatal(err)
	}
	if difficulty != domain.DifficultyMedium {
		t.Fatalf("default difficulty = %q, want medium", difficulty)
	}
	_, err := pool.Exec(ctx, `INSERT INTO public.core_questions (jd_id, content, difficulty) VALUES ($1, 'Bad?', 'expert')`, jd)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23514" {
		t.Fatalf("an unknown difficulty was not refused by the check: %v", err)
	}
}

func TestGeneratedAndEditedDifficultyAreStored(t *testing.T) {
	ctx, pool := openPool(t, time.Minute)
	s := newSeed(t, ctx, pool)
	defer s.cleanup()
	f := newGradingFixture(t, ctx, s)
	easy, hard := f.goodQuestion("Define a goroutine?"), f.goodQuestion("Design a worker pool under backpressure?")
	easy.Difficulty, hard.Difficulty = domain.DifficultyEasy, domain.DifficultyHard
	saved := f.fill(t, ctx, easy, hard, f.goodQuestion("How does a channel block?"))
	byContent := map[string]domain.BankQuestion{}
	for _, q := range saved {
		byContent[q.Content] = q
	}
	for content, want := range map[string]string{"Define a goroutine?": "easy", "Design a worker pool under backpressure?": "hard", "How does a channel block?": "medium"} {
		if got := byContent[content].Difficulty; got != want {
			t.Fatalf("%q difficulty = %q, want %q", content, got, want)
		}
	}

	if err := f.jobs.Submit(ctx, f.recruiter, f.posting, postingpolicy.Version()); err != nil {
		t.Fatal(err)
	}
	question := byContent["How does a channel block?"]
	step := domain.DifficultyHard
	edited, err := f.bank.WriteQuestion(ctx, f.recruiter, f.posting, &question.ID, domain.QuestionPatch{Difficulty: &step, PreviousRevision: question.Revision})
	if err != nil {
		t.Fatal(err)
	}
	if edited.Difficulty != domain.DifficultyHard || edited.Revision == question.Revision {
		t.Fatalf("edited = %+v; want hard with a new revision", edited)
	}
	if edited.Content != question.Content || edited.ExpectedAnswer == nil || *edited.ExpectedAnswer != *question.ExpectedAnswer {
		t.Fatal("a difficulty edit changed other fields")
	}
	if _, submitted := f.state(t, ctx); submitted {
		t.Fatal("a difficulty edit did not withdraw the submission")
	}
	same, err := f.bank.WriteQuestion(ctx, f.recruiter, f.posting, &question.ID, domain.QuestionPatch{Difficulty: &step, PreviousRevision: edited.Revision})
	if err != nil || same.Revision != edited.Revision {
		t.Fatalf("an identical difficulty edit changed the question: %v", err)
	}
	medium := domain.DifficultyMedium
	_, err = f.bank.WriteQuestion(ctx, f.recruiter, f.posting, &question.ID, domain.QuestionPatch{Difficulty: &medium, PreviousRevision: question.Revision})
	wantCode(t, err, apperror.CodeQuestionStale)
}

// An import keeps the Bank question's difficulty; one without a difficulty arrives as medium.
func TestImportFromBankKeepsTheDifficulty(t *testing.T) {
	ctx, pool := openPool(t, time.Minute)
	s := newSeed(t, ctx, pool)
	defer s.cleanup()
	f := newGradingFixture(t, ctx, s)
	hard := "hard"
	ids := map[string]*string{"Explain a hard trade-off?": &hard, "Explain a step-less thing?": nil}
	var requested []uuid.UUID
	for content, difficulty := range ids {
		id := uuid.New()
		s.exec(`INSERT INTO public.reusable_questions (id, owner_id, content, normalized_hash, difficulty, rubric_id, expected_answer)
			VALUES ($1, $2, $3, $4, $5, $6, 'Key points of a strong answer.')`, id, f.recruiter, content, questiontext.NormalizedHash(content), difficulty, f.rubric)
		s.later(`DELETE FROM public.reusable_questions WHERE id = $1`, id)
		requested = append(requested, id)
	}
	result, err := f.bank.ImportFromBank(ctx, f.recruiter, f.posting, requested)
	if err != nil {
		t.Fatal(err)
	}
	if result.Imported != 2 {
		t.Fatalf("imported = %d, want 2", result.Imported)
	}
	for _, q := range result.Questions {
		want := map[string]string{"Explain a hard trade-off?": "hard", "Explain a step-less thing?": "medium"}[q.Content]
		if q.Difficulty != want {
			t.Fatalf("%q difficulty = %q, want %q", q.Content, q.Difficulty, want)
		}
	}
}

// The hint names each active metric the bank covers without every step, and goes away once it has them all.
func TestDifficultyGapsFollowTheBank(t *testing.T) {
	ctx, pool := openPool(t, time.Minute)
	s := newSeed(t, ctx, pool)
	defer s.cleanup()
	f := newGradingFixture(t, ctx, s)
	easy, medium := f.goodQuestion("Define a mutex?"), f.goodQuestion("How does a mutex differ from a channel?")
	easy.Difficulty, medium.Difficulty = domain.DifficultyEasy, domain.DifficultyMedium
	f.fill(t, ctx, easy, medium)
	gaps, err := f.bank.DifficultyGaps(ctx, f.posting, f.jd)
	if err != nil {
		t.Fatal(err)
	}
	var metrics int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM public.metrics`).Scan(&metrics); err != nil {
		t.Fatal(err)
	}
	if len(gaps) != metrics {
		t.Fatalf("gaps = %d, want one per metric (%d): the complete rubric covers them all", len(gaps), metrics)
	}
	for _, gap := range gaps {
		if gap.MetricName == "" || len(gap.Missing) != 1 || gap.Missing[0] != domain.DifficultyHard {
			t.Fatalf("gap = %+v, want only hard missing", gap)
		}
	}
	hard := f.goodQuestion("Design a lock-free queue and defend it?")
	hard.Difficulty = domain.DifficultyHard
	if _, err := f.bank.AppendForPosting(ctx, f.recruiter, f.posting, []domain.GeneratedQuestion{hard}, 2, nil, nil); err != nil {
		t.Fatal(err)
	}
	if gaps, err = f.bank.DifficultyGaps(ctx, f.posting, f.jd); err != nil || len(gaps) != 0 {
		t.Fatalf("gaps after a hard question = %+v, %v; want none", gaps, err)
	}
}
