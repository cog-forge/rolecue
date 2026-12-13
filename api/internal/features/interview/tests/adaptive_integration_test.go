//go:build integration

package tests

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/repository"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/google/uuid"
)

// Adaptive core questions (KAN-394) against the real schema (migration 65): the decision for a position is
// stored once, when the previous core question ended, and nothing that comes later changes it.

type adaptiveFixture struct {
	ctx       context.Context
	s         *seed
	repo      *repository.Repository
	svc       *service.Service
	candidate uuid.UUID
	interview uuid.UUID
	jd        uuid.UUID
	// planned holds the question planned for each position, in position order.
	planned []uuid.UUID
	// metrics are three distinct catalog metrics; planned[i] is graded on metrics[i].
	metrics []uuid.UUID
	rubrics []uuid.UUID
}

// newAdaptiveFixture starts a practice session over a bank of exactly three questions (so the plan is all of
// them), each with a one-metric rubric, and returns the stored plan.
func newAdaptiveFixture(t *testing.T) adaptiveFixture {
	t.Helper()
	return newAdaptiveFixtureOf(t, 3, nil)
}

// newAdaptiveFixtureOf is newAdaptiveFixture for a bank of n questions; configure, when set, runs on the service
// before the session starts (a signaler, a settings source).
func newAdaptiveFixtureOf(t *testing.T, n int, configure func(*service.Service)) adaptiveFixture {
	t.Helper()
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, int32(n))
	if configure != nil {
		configure(svc)
	}
	candidate := s.user("candidate")
	s.wallet(candidate, 20)
	profile, _ := s.confirmedProfile(candidate, n)
	session, _, err := svc.Create(ctx, candidate, "candidate", practiceInput(profile))
	if err != nil {
		t.Fatal(err)
	}
	f := adaptiveFixture{ctx: ctx, s: s, repo: repository.NewRepository(pool), svc: svc, candidate: candidate, interview: session.ID}
	if err := pool.QueryRow(ctx, `SELECT jd_id FROM public.role_profiles WHERE id = $1`, profile).Scan(&f.jd); err != nil {
		t.Fatal(err)
	}
	f.planned = f.questionIDs("core_question_id")
	if len(f.planned) != n {
		t.Fatalf("plan has %d questions, want %d", len(f.planned), n)
	}
	f.metrics = s.catalogMetrics()[:n]
	for i, id := range f.planned {
		rubric := s.rubric(f.metrics[i])
		f.rubrics = append(f.rubrics, rubric)
		s.exec(`UPDATE public.core_questions SET rubric_id = $2 WHERE id = $1`, id, rubric)
	}
	return f
}

// questionIDs reads one uuid column of interview_questions in position order.
func (f adaptiveFixture) questionIDs(column string) []uuid.UUID {
	f.s.t.Helper()
	rows, err := f.s.pool.Query(f.ctx, `SELECT `+column+` FROM public.interview_questions WHERE interview_id = $1 ORDER BY position`, f.interview)
	if err != nil {
		f.s.t.Fatal(err)
	}
	defer rows.Close()
	var out []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			f.s.t.Fatal(err)
		}
		out = append(out, id)
	}
	return out
}

// variant adds a bank question of the step graded on the same rubric as the question planned at position.
func (f adaptiveFixture) variant(step string, position int) uuid.UUID {
	f.s.t.Helper()
	id := uuid.New()
	f.s.exec(`INSERT INTO public.core_questions (id, jd_id, content, rubric_id, difficulty) VALUES ($1, $2, $3, $4, $5)`,
		id, f.jd, "variant "+id.String(), f.rubrics[position-1], step)
	return id
}

// end answers the core question at position and stores its signal, as the service does when it ends.
func (f adaptiveFixture) end(t *testing.T, position int32, signal domain.Signal) {
	t.Helper()
	if _, err := f.repo.AppendTurn(f.ctx, f.candidate, f.interview, position, "answer"); err != nil {
		t.Fatal(err)
	}
	if err := f.repo.SaveSignal(f.ctx, f.candidate, f.interview, position, signal, domain.SignalFromModel); err != nil {
		t.Fatal(err)
	}
}

func (f adaptiveFixture) choose(t *testing.T) bool {
	t.Helper()
	decided, err := f.repo.ChooseNext(f.ctx, f.candidate, f.interview)
	if err != nil {
		t.Fatal(err)
	}
	return decided
}

// storedChoice holds what a position stores; an empty step or reason is NULL.
type storedChoice struct {
	asked, planned uuid.UUID
	step, reason   string
}

func (f adaptiveFixture) stored(position int) storedChoice {
	f.s.t.Helper()
	var c storedChoice
	err := f.s.pool.QueryRow(f.ctx, `SELECT core_question_id, planned_core_question_id, COALESCE(difficulty_step, ''), COALESCE(choice_reason, '')
		FROM public.interview_questions WHERE interview_id = $1 AND position = $2`, f.interview, position).
		Scan(&c.asked, &c.planned, &c.step, &c.reason)
	if err != nil {
		f.s.t.Fatal(err)
	}
	return c
}

func TestTheSessionStartKeepsThePlanAsPlanned(t *testing.T) {
	f := newAdaptiveFixture(t)
	asked, planned := f.questionIDs("core_question_id"), f.questionIDs("planned_core_question_id")
	for i := range asked {
		if asked[i] != planned[i] {
			t.Fatalf("position %d: asked %v, planned %v", i+1, asked[i], planned[i])
		}
	}
	if n := f.s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND (difficulty_step IS NOT NULL OR choice_reason IS NOT NULL)`, f.interview); n != 0 {
		t.Fatalf("%d positions carry a decision before any question ended", n)
	}
}

func TestAWeakAnswerGivesTheNextPositionAnEasierVariantOnce(t *testing.T) {
	f := newAdaptiveFixture(t)
	easy := f.variant("easy", 2)
	f.variant("easy", 3) // an easy variant of another position's metric is not a variant of position 2

	if f.choose(t) {
		t.Fatal("a decision was made before any question ended")
	}
	f.end(t, 1, domain.SignalWeak)
	if !f.choose(t) {
		t.Fatal("nothing was decided after a weak answer")
	}
	got := f.stored(2)
	if got.asked != easy || got.planned != f.planned[1] || got.step != "easy" || got.reason != "easier" {
		t.Fatalf("position 2 = %+v, want the easy variant of %v", got, f.planned[1])
	}
	if f.stored(1).asked != f.planned[0] || f.stored(3).asked != f.planned[2] {
		t.Fatal("another position changed")
	}

	// A repeat, a retried label and a late label change nothing.
	if f.choose(t) {
		t.Fatal("a position was decided twice")
	}
	if err := f.repo.SaveSignal(f.ctx, f.candidate, f.interview, 1, domain.SignalStrong, domain.SignalFromModel); err != nil {
		t.Fatal(err)
	}
	if f.choose(t) || f.stored(2) != got {
		t.Fatalf("a late label changed position 2: %+v", f.stored(2))
	}
}

func TestWithoutAVariantThePlannedQuestionIsAskedAndTheStepStillMoves(t *testing.T) {
	f := newAdaptiveFixture(t)
	f.end(t, 1, domain.SignalWeak)
	if !f.choose(t) {
		t.Fatal("nothing was decided")
	}
	got := f.stored(2)
	if got.asked != f.planned[1] || got.step != "easy" || got.reason != "no_variant" {
		t.Fatalf("position 2 = %+v", got)
	}
}

func TestTheNextDecisionStartsFromTheStoredStep(t *testing.T) {
	f := newAdaptiveFixture(t)
	f.variant("easy", 2)
	easyThird := f.variant("easy", 3)
	f.end(t, 1, domain.SignalWeak)
	f.choose(t)
	// Position 2 asked an easy variant. An adequate answer holds the step, so position 3 is easy too.
	f.end(t, 2, domain.SignalAdequate)
	if !f.choose(t) {
		t.Fatal("position 3 was not decided")
	}
	got := f.stored(3)
	if got.asked != easyThird || got.step != "easy" || got.reason != "hold" {
		t.Fatalf("position 3 = %+v", got)
	}
	// Nothing is left to decide after the last position.
	f.end(t, 3, domain.SignalStrong)
	if f.choose(t) {
		t.Fatal("a position past the last was decided")
	}
}

func TestAQuestionAlreadyDeliveredIsNeverChanged(t *testing.T) {
	f := newAdaptiveFixture(t)
	f.variant("easy", 2)
	f.s.exec(`UPDATE public.interview_questions SET spoken_text = 'already asked', asked_at = now() WHERE interview_id = $1 AND position = 2`, f.interview)
	f.end(t, 1, domain.SignalWeak)
	if f.choose(t) {
		t.Fatal("a delivered question was replaced")
	}
	if got := f.stored(2); got.asked != f.planned[1] || got.reason != "" {
		t.Fatalf("position 2 = %+v", got)
	}
}

func TestAnEndedSessionDecidesNothing(t *testing.T) {
	f := newAdaptiveFixture(t)
	f.variant("easy", 2)
	f.end(t, 1, domain.SignalWeak)
	if _, err := f.repo.End(f.ctx, domain.EndParams{CandidateID: f.candidate, ID: f.interview, Cause: domain.EndByCandidate}); err != nil {
		t.Fatal(err)
	}
	if f.choose(t) {
		t.Fatal("an ended session was decided")
	}
}

func TestPracticeKeepsTheRoadmapItemOfThePlannedQuestion(t *testing.T) {
	f := newAdaptiveFixture(t)
	var profile uuid.UUID
	if err := f.s.pool.QueryRow(f.ctx, `SELECT role_profile_id FROM public.interviews WHERE id = $1`, f.interview).Scan(&profile); err != nil {
		t.Fatal(err)
	}
	topics, _ := f.s.roadmapOf(profile, "ready", 0, 0)
	f.s.exec(`UPDATE public.core_questions SET roadmap_item_id = $2 WHERE id = $1`, f.planned[1], topics[0])
	other, same := f.variant("easy", 2), f.variant("easy", 2)
	f.s.exec(`UPDATE public.core_questions SET roadmap_item_id = $2 WHERE id = $1`, other, topics[1])
	f.s.exec(`UPDATE public.core_questions SET roadmap_item_id = $2 WHERE id = $1`, same, topics[0])
	f.end(t, 1, domain.SignalWeak)
	if !f.choose(t) {
		t.Fatal("nothing was decided")
	}
	if got := f.stored(2); got.asked != same {
		t.Fatalf("position 2 asked %v, want the variant of the same Roadmap item %v", got.asked, same)
	}
}

func TestARecruitmentSessionAdaptsLikeAPracticeOne(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, 3)
	candidate, _, interview := s.timedRecruitment(svc, nil)
	repo := repository.NewRepository(pool)
	f := adaptiveFixture{ctx: ctx, s: s, repo: repo, candidate: candidate, interview: interview}
	if err := pool.QueryRow(ctx, `SELECT jp.jd_id FROM public.interviews i JOIN public.applications a ON a.id = i.application_id
		JOIN public.job_postings jp ON jp.id = a.job_posting_id WHERE i.id = $1`, interview).Scan(&f.jd); err != nil {
		t.Fatal(err)
	}
	f.planned = f.questionIDs("core_question_id")
	metric := s.catalogMetrics()[0]
	rubric := s.rubric(metric)
	f.rubrics = []uuid.UUID{rubric, rubric, rubric}
	for _, id := range f.planned {
		s.exec(`UPDATE public.core_questions SET rubric_id = $2 WHERE id = $1`, id, rubric)
	}
	hard := f.variant("hard", 2)
	f.end(t, 1, domain.SignalStrong)
	if !f.choose(t) {
		t.Fatal("nothing was decided")
	}
	// One strong answer holds the step, and the plan was medium: the planned question is asked, as a hold.
	if got := f.stored(2); got.asked != f.planned[1] || got.reason != "hold" {
		t.Fatalf("position 2 = %+v", got)
	}
	f.end(t, 2, domain.SignalStrong)
	if !f.choose(t) {
		t.Fatal("position 3 was not decided")
	}
	got := f.stored(3)
	if got.step != "hard" {
		t.Fatalf("position 3 = %+v, want the step hard", got)
	}
	if got.asked != hard {
		t.Fatalf("position 3 asked %v, want the hard variant %v", got.asked, hard)
	}
}
