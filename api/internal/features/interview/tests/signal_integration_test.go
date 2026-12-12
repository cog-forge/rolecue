//go:build integration

package tests

import (
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// These tests cover the steering signal storage of KAN-392 against the real schema (migration 63).

func TestASkippedCoreQuestionIsStoredAsWeakFromTheSkip(t *testing.T) {
	ctx, f := newDraftFixture(t)
	if _, err := f.repo.SkipTurn(ctx, f.candidate, f.interview, f.question, 1); err != nil {
		t.Fatal(err)
	}
	stored := f.s.count(`SELECT count(*) FROM public.interview_questions
		WHERE interview_id = $1 AND position = 1 AND signal = 'weak' AND signal_source = 'skip'`, f.interview)
	if stored != 1 {
		t.Fatalf("skip signal rows = %d", stored)
	}
	signals, err := f.repo.Signals(ctx, f.interview)
	if err != nil {
		t.Fatal(err)
	}
	if len(signals) < 1 || signals[0] != domain.SignalWeak {
		t.Fatalf("signals = %v", signals)
	}
	// A skipped core question is not labelled by the model.
	in, err := f.repo.SignalContext(ctx, f.candidate, f.interview)
	if err != nil || in != nil {
		t.Fatalf("SignalContext = %+v, %v; want nothing to label", in, err)
	}
}

func TestTheSignalContextHoldsTheEndedCoreQuestion(t *testing.T) {
	ctx, f := newDraftFixture(t)
	if in, err := f.repo.SignalContext(ctx, f.candidate, f.interview); err != nil || in != nil {
		t.Fatalf("before any answer: %+v, %v", in, err)
	}
	if _, err := f.repo.AppendTurn(ctx, f.candidate, f.interview, f.question.Position, "core answer"); err != nil {
		t.Fatal(err)
	}
	followUp, err := f.repo.SaveFollowUp(ctx, f.candidate, f.interview, "", domain.AskedQuestion{Position: 2, QuestionNumber: 1, Kind: domain.TurnFollowUp, Text: "Why?"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.repo.AppendFollowUp(ctx, f.candidate, f.interview, *followUp.Question, "because", 1); err != nil {
		t.Fatal(err)
	}
	in, err := f.repo.SignalContext(ctx, f.candidate, f.interview)
	if err != nil || in == nil {
		t.Fatalf("SignalContext = %+v, %v", in, err)
	}
	if in.QuestionNumber != 1 || in.FollowUps != 1 || len(in.Exchanges) != 2 || in.CoreQuestion != f.question.Text ||
		in.Exchanges[0].Answer != "core answer" || in.Exchanges[1].Answer != "because" {
		t.Fatalf("context = %+v", in)
	}

	if err := f.repo.SaveSignal(ctx, f.candidate, f.interview, 1, domain.SignalOffFocus, domain.SignalFromModel); err != nil {
		t.Fatal(err)
	}
	stored := f.s.count(`SELECT count(*) FROM public.interview_questions
		WHERE interview_id = $1 AND position = 1 AND signal = 'off_focus' AND signal_source = 'model'`, f.interview)
	if stored != 1 {
		t.Fatalf("model signal rows = %d", stored)
	}
	// No signal writes nothing.
	if err := f.repo.SaveSignal(ctx, f.candidate, f.interview, 2, domain.SignalNone, domain.SignalFromModel); err != nil {
		t.Fatal(err)
	}
	if n := f.s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND signal IS NOT NULL`, f.interview); n != 1 {
		t.Fatalf("signal rows = %d", n)
	}
}

func TestTheSchemaRefusesAnUnknownSignalAndAcceptsStoppedEarly(t *testing.T) {
	ctx, f := newDraftFixture(t)
	_, err := f.s.pool.Exec(ctx, `UPDATE public.interview_questions SET signal = 'excellent', signal_source = 'model' WHERE interview_id = $1`, f.interview)
	if err == nil {
		t.Fatal("an unknown signal must be refused")
	}
	_, err = f.s.pool.Exec(ctx, `UPDATE public.interview_questions SET signal = 'weak' WHERE interview_id = $1`, f.interview)
	if err == nil {
		t.Fatal("a signal without its source must be refused")
	}
	if _, err := f.repo.AppendTurn(ctx, f.candidate, f.interview, f.question.Position, "answer"); err != nil {
		t.Fatal(err)
	}
	result, err := f.repo.End(ctx, domain.EndParams{CandidateID: f.candidate, ID: f.interview, Cause: domain.EndEarlyStop})
	if err != nil {
		t.Fatal(err)
	}
	if reason := result.Session.EndReason; reason == nil || *reason != domain.EndStoppedEarly {
		t.Fatalf("session = %+v", result.Session)
	}
	if _, err := f.repo.SignalContext(ctx, f.candidate, f.interview); !errors.Is(err, domain.ErrInterviewCompleted) {
		t.Fatalf("SignalContext after the end = %v", err)
	}
}
