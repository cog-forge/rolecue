//go:build integration

package tests

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/repository"
	"github.com/google/uuid"
)

// The answer draft (migration 000046, KAN-389) against the real database: it is kept for the open question
// only, becomes the answer when confirmed or when the time limit ends the session, and is dropped by every
// other ending.

type draftFixture struct {
	s         *seed
	repo      *repository.Repository
	candidate uuid.UUID
	interview uuid.UUID
	question  domain.AskedQuestion
}

// newDraftFixture is a started recruitment session without a time limit whose first question was delivered.
func newDraftFixture(t *testing.T) (context.Context, draftFixture) {
	t.Helper()
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, 2)
	candidate, _, interview := s.timedRecruitment(svc, nil)
	delivery, err := svc.Deliver(ctx, candidate, "candidate", interview)
	if err != nil {
		t.Fatal(err)
	}
	return ctx, draftFixture{s: s, repo: repository.NewRepository(pool), candidate: candidate, interview: interview, question: *delivery.Question}
}

func (f draftFixture) save(t *testing.T, ctx context.Context, text string, base int32) domain.AnswerDraft {
	t.Helper()
	draft, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, f.question, domain.Take{Text: text, Audio: time.Second, Base: base})
	if err != nil {
		t.Fatalf("SaveDraft: %v", err)
	}
	return draft
}

// reviewed is the draft of one recording of question, as the socket holding it would confirm it.
func reviewed(question domain.AskedQuestion, take int32) domain.AnswerDraft {
	return domain.AnswerDraft{Position: question.Position, Kind: question.Kind, Question: question.Text, Take: take}
}

func (f draftFixture) rows() (turns, drafts int) {
	return f.s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, f.interview),
		f.s.count(`SELECT count(*) FROM public.answer_drafts WHERE interview_id = $1`, f.interview)
}

func (f draftFixture) stored(text string) bool {
	return f.s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1 AND answer = $2`, f.interview, text) == 1
}

func TestDraftIsSavedReplacedAndConfirmed(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "first", 0)
	f.save(t, ctx, "second", 1)

	delivery, err := f.repo.Deliver(ctx, f.candidate, f.interview, "")
	if err != nil {
		t.Fatal(err)
	}
	if delivery.Draft == nil || delivery.Draft.Take != 2 || delivery.Draft.Transcript != "second" || delivery.Draft.Audio != time.Second {
		t.Fatalf("delivered draft = %+v", delivery.Draft)
	}
	for range 2 {
		session, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(f.question, 2))
		if err != nil {
			t.Fatalf("ConfirmDraft: %v", err)
		}
		if session.AnsweredTurns != 1 {
			t.Fatalf("answered = %d", session.AnsweredTurns)
		}
	}
	if turns, drafts := f.rows(); turns != 1 || drafts != 0 || !f.stored("second") {
		t.Fatalf("turns=%d drafts=%d", turns, drafts)
	}
}

// Migration 000104: the edited text is the answer, and what was heard is kept next to it until retention.
func TestEditedDraftKeepsWhatWasHeard(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "cough car", 0)
	draft, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, f.question, domain.Take{Text: "and go", Append: true, Base: 1, BaseText: "Kafka"})
	if err != nil || draft.Transcript != "Kafka and go" {
		t.Fatalf("draft = %+v, err = %v", draft, err)
	}
	delivery, err := f.repo.Deliver(ctx, f.candidate, f.interview, "")
	if err != nil || delivery.Draft == nil || delivery.Draft.Heard == nil || *delivery.Draft.Heard != "cough car and go" {
		t.Fatalf("delivered draft = %+v, err = %v", delivery.Draft, err)
	}
	if _, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(f.question, 2).Edit("Kafka and Go")); err != nil {
		t.Fatal(err)
	}
	turns, err := f.repo.ListTranscript(ctx, f.interview)
	if err != nil || len(turns) != 1 || turns[0].Answer == nil || *turns[0].Answer != "Kafka and Go" ||
		turns[0].Heard == nil || *turns[0].Heard != "cough car and go" {
		t.Fatalf("turns = %+v, err = %v", turns, err)
	}
}

func TestDraftConfidencePersistsThroughRepository(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "first", 0)
	for _, tt := range []struct {
		take domain.Take
		want bool
	}{
		{domain.Take{Text: "low confidence", Base: 1, LowConfidence: true}, true},
		{domain.Take{Text: "more", Base: 2, Append: true}, true},
	} {
		if _, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, f.question, tt.take); err != nil {
			t.Fatal(err)
		}
		delivery, err := f.repo.Deliver(ctx, f.candidate, f.interview, "")
		if err != nil || delivery.Draft == nil || delivery.Draft.LowConfidence != tt.want {
			t.Fatalf("delivery = %+v, err = %v", delivery.Draft, err)
		}
	}
}

func TestConfirmRefusesAStaleDraft(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "first", 0)
	f.save(t, ctx, "second", 1)
	if _, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(f.question, 1)); !errors.Is(err, domain.ErrDraftOutOfDate) {
		t.Fatalf("err = %v, want ErrDraftOutOfDate", err)
	}
	if turns, drafts := f.rows(); turns != 0 || drafts != 1 {
		t.Fatalf("turns=%d drafts=%d", turns, drafts)
	}
}

// Two sockets on two API instances can hold a follow-up and a core question at one position, and both
// drafts are take 1: confirming one must never store the other's words.
func TestConfirmRefusesTheDraftOfAnotherQuestion(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "core answer", 0)
	if _, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(f.question, 1)); err != nil {
		t.Fatal(err)
	}
	followUp := domain.AskedQuestion{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Text: "Why?", AskedAt: time.Now().UTC()}
	seen, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, followUp, domain.Take{Text: "about the follow-up"})
	if err != nil {
		t.Fatal(err)
	}
	core := domain.AskedQuestion{Position: 2, QuestionNumber: 2, Kind: domain.TurnCore, Text: "Q2", AskedAt: time.Now().UTC()}
	if _, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, core, domain.Take{Text: "about question two"}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, seen); !errors.Is(err, domain.ErrDraftOutOfDate) {
		t.Fatalf("err = %v, want ErrDraftOutOfDate", err)
	}
	if turns, drafts := f.rows(); turns != 1 || drafts != 1 {
		t.Fatalf("turns=%d drafts=%d", turns, drafts)
	}
}

func TestEndForTimeLimitStoresTheDraft(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "what I had", 0)
	result, err := f.repo.End(ctx, domain.EndParams{CandidateID: f.candidate, ID: f.interview, Cause: domain.EndTimeLimit})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Ended || result.Session.AnsweredTurns != 1 || result.Session.EndReason == nil || *result.Session.EndReason != domain.EndTimedOut {
		t.Fatalf("result = %+v", result.Session)
	}
	if _, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(f.question, 1)); !errors.Is(err, domain.ErrInterviewCompleted) {
		t.Fatalf("confirm after the end: %v", err)
	}
	if turns, drafts := f.rows(); turns != 1 || drafts != 0 || !f.stored("what I had") {
		t.Fatalf("turns=%d drafts=%d", turns, drafts)
	}
}

func TestEndForLeaveDropsTheDraft(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "never confirmed", 0)
	if _, err := f.repo.End(ctx, domain.EndParams{CandidateID: f.candidate, ID: f.interview, Cause: domain.EndByCandidate}); err != nil {
		t.Fatal(err)
	}
	if turns, drafts := f.rows(); turns != 0 || drafts != 0 {
		t.Fatalf("turns=%d drafts=%d", turns, drafts)
	}
}

func TestFollowUpDraftIsDeliveredAgain(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "core answer", 0)
	if _, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(f.question, 1)); err != nil {
		t.Fatal(err)
	}
	followUp := domain.AskedQuestion{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Text: "Why that choice?", AskedAt: time.Now().UTC()}
	if _, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, followUp, domain.Take{Text: "because"}); err != nil {
		t.Fatal(err)
	}
	delivery, err := f.repo.Deliver(ctx, f.candidate, f.interview, "")
	if err != nil {
		t.Fatal(err)
	}
	q := delivery.Question
	if q == nil || q.Kind != domain.TurnFollowUp || q.Text != "Why that choice?" || q.Position != 2 || q.QuestionNumber != 1 || delivery.Draft == nil {
		t.Fatalf("question = %+v draft = %+v", q, delivery.Draft)
	}
	if asked := f.s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND position = 2 AND asked_at IS NOT NULL`, f.interview); asked != 0 {
		t.Fatal("core question 2 was marked as asked")
	}
	session, err := f.repo.ConfirmDraft(ctx, f.candidate, f.interview, reviewed(followUp, 1))
	if err != nil || session.AnsweredTurns != 2 || session.AnsweredCount != 1 {
		t.Fatalf("confirm follow-up: %+v, %v", session, err)
	}

	// A follow-up of the last core question is asked again too, although no core question is left.
	if _, err := f.repo.AppendTurn(ctx, f.candidate, f.interview, 3, "second core answer"); err != nil {
		t.Fatal(err)
	}
	last := domain.AskedQuestion{Position: 4, QuestionNumber: 2, Kind: domain.TurnFollowUp, Text: "And then?", AskedAt: time.Now().UTC()}
	if _, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, last, domain.Take{Text: "then"}); err != nil {
		t.Fatal(err)
	}
	delivery, err = f.repo.Deliver(ctx, f.candidate, f.interview, "")
	if err != nil || delivery.Question == nil || delivery.Question.Text != "And then?" || delivery.Question.QuestionNumber != 2 {
		t.Fatalf("last follow-up = %+v, %v", delivery.Question, err)
	}
}

func TestDraftCountsAsActivity(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.s.exec(`UPDATE public.interviews SET started_at = now() - interval '1 hour' WHERE id = $1`, f.interview)
	f.s.askedAgo(f.interview, time.Hour)
	f.save(t, ctx, "still here", 0)
	now := time.Now()
	idle := now.Add(-abandonTimeout)
	refs, err := f.repo.ListAbandoned(ctx, now, idle, 1000)
	if err != nil {
		t.Fatal(err)
	}
	for _, ref := range refs {
		if ref.ID == f.interview {
			t.Fatal("a session with a fresh draft is listed as abandoned")
		}
	}
	result, err := f.repo.End(ctx, domain.EndParams{CandidateID: f.candidate, ID: f.interview, Cause: domain.EndBySystem, IdleBefore: &idle})
	if err != nil || result.Ended {
		t.Fatalf("an active session was ended: %+v, %v", result, err)
	}
}

func TestTypedAnswerAndStaleCleanup(t *testing.T) {
	ctx, f := newDraftFixture(t)
	f.save(t, ctx, "spoken", 0)
	if _, err := f.repo.AppendTurn(ctx, f.candidate, f.interview, 1, "typed instead"); err != nil {
		t.Fatal(err)
	}
	if turns, drafts := f.rows(); turns != 1 || drafts != 0 || !f.stored("typed instead") {
		t.Fatalf("turns=%d drafts=%d", turns, drafts)
	}

	next := domain.AskedQuestion{Position: 2, QuestionNumber: 2, Kind: domain.TurnCore, Text: "Q2", AskedAt: time.Now().UTC()}
	if _, err := f.repo.SaveDraft(ctx, f.candidate, f.interview, next, domain.Take{Text: "left behind"}); err != nil {
		t.Fatal(err)
	}
	f.s.exec(`UPDATE public.answer_drafts SET updated_at = now() - interval '25 hours' WHERE interview_id = $1`, f.interview)
	if _, err := f.repo.DeleteStaleDrafts(ctx, time.Now().Add(-24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, drafts := f.rows(); drafts != 0 {
		t.Fatal("the stale draft stayed")
	}
}
