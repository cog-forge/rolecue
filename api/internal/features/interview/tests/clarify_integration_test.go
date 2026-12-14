//go:build integration

package tests

import (
	"errors"
	"sync"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/repository"
)

// Clarifying a question (migration 000081, KAN-414) against the real database: the context a clarification
// reads, the rephrasings kept under the two caps, and that nothing of the conversation changes.

func TestClarifyContextReadsAPracticeSessionAndStoresRephrasingsUnderTheCaps(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool, 3)
	repo := repository.NewRepository(pool)
	candidate := s.user("candidate")
	s.wallet(candidate, 20)
	profile, _ := s.confirmedProfile(candidate, 4)
	session, _, err := svc.Create(ctx, candidate, "candidate", practiceInput(profile))
	if err != nil {
		t.Fatal(err)
	}
	delivery, err := svc.Deliver(ctx, candidate, "candidate", session.ID)
	if err != nil {
		t.Fatal(err)
	}
	question := *delivery.Question
	turnsBefore := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, session.ID)
	questionsBefore := s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1`, session.ID)

	read, err := repo.ClarifyContext(ctx, candidate, session.ID, question)
	if err != nil {
		t.Fatal(err)
	}
	if read.Type != domain.TypePractice || read.RoleTitle == "" || len(read.Earlier) != 0 || read.InSession != 0 {
		t.Fatalf("context = %+v", read)
	}

	// Two requests per question, eight per session.
	for i, text := range []string{"first way", "second way"} {
		texts, stored, err := repo.AppendRephrase(ctx, candidate, session.ID, question.Position, text, 2, 8)
		if err != nil || !stored || len(texts) != i+1 {
			t.Fatalf("append %d: %v %v %v", i, texts, stored, err)
		}
	}
	texts, stored, err := repo.AppendRephrase(ctx, candidate, session.ID, question.Position, "third way", 2, 8)
	if err != nil || stored || len(texts) != 2 || texts[1] != "second way" {
		t.Fatalf("third: %v %v %v", texts, stored, err)
	}
	read, _ = repo.ClarifyContext(ctx, candidate, session.ID, question)
	if len(read.Earlier) != 2 || read.InSession != 2 {
		t.Fatalf("after: %+v", read)
	}
	// The session cap counts every position.
	if _, stored, _ := repo.AppendRephrase(ctx, candidate, session.ID, question.Position+1, "other question", 2, 2); stored {
		t.Fatal("the session cap of 2 must refuse a third rephrasing in the session")
	}
	// A cap of 0 switches the model off.
	if _, stored, _ := repo.AppendRephrase(ctx, candidate, session.ID, question.Position+5, "x", 0, 8); stored {
		t.Fatal("a cap of 0 stored a rephrasing")
	}

	if s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, session.ID) != turnsBefore ||
		s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1`, session.ID) != questionsBefore {
		t.Fatal("a clarification changed the conversation")
	}

	// Another Candidate can neither read nor write it.
	other := s.user("candidate")
	if _, err := repo.ClarifyContext(ctx, other, session.ID, question); !errors.Is(err, domain.ErrInterviewNotFound) {
		t.Fatalf("other candidate read: %v", err)
	}
	if _, _, err := repo.AppendRephrase(ctx, other, session.ID, question.Position, "x", 2, 8); !errors.Is(err, domain.ErrInterviewNotFound) {
		t.Fatalf("other candidate write: %v", err)
	}
}

func TestConcurrentRephrasingsNeverPassTheCap(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool, 3)
	repo := repository.NewRepository(pool)
	candidate := s.user("candidate")
	s.wallet(candidate, 20)
	profile, _ := s.confirmedProfile(candidate, 4)
	session, _, err := svc.Create(ctx, candidate, "candidate", practiceInput(profile))
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	stored := make(chan bool, 8)
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, ok, err := repo.AppendRephrase(ctx, candidate, session.ID, 1, "a way", 2, 8)
			if err != nil {
				t.Error(err)
			}
			stored <- ok
		}()
	}
	wg.Wait()
	close(stored)
	n := 0
	for ok := range stored {
		if ok {
			n++
		}
	}
	if n != 2 || s.count(`SELECT cardinality(texts) FROM public.interview_clarifications WHERE interview_id = $1 AND position = 1`, session.ID) != 2 {
		t.Fatalf("stored %d rephrasings, want 2", n)
	}
}

func TestClarifyContextCarriesTheApprovedTextAndTheGuardMaterialOfARecruitmentQuestion(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, 2)
	repo := repository.NewRepository(pool)
	candidate, _, interview := s.timedRecruitment(svc, nil)
	delivery, err := svc.Deliver(ctx, candidate, "candidate", interview)
	if err != nil {
		t.Fatal(err)
	}
	question := *delivery.Question
	read, err := repo.ClarifyContext(ctx, candidate, interview, question)
	if err != nil || read.Type != domain.TypeRecruitment || read.Approved != "" {
		t.Fatalf("before: %+v, %v", read, err)
	}
	s.exec(`UPDATE public.core_questions SET clarification = 'We ask what the service keeps.', expected_answer = 'A reference answer.'
		WHERE id = (SELECT core_question_id FROM public.interview_questions WHERE interview_id = $1 AND position = $2)`, interview, question.QuestionNumber)
	read, err = repo.ClarifyContext(ctx, candidate, interview, question)
	if err != nil || read.Approved != "We ask what the service keeps." || len(read.Guard) == 0 || read.Guard[0] != "A reference answer." {
		t.Fatalf("after: %+v, %v", read, err)
	}
	// The snapshot has a database limit of 600 characters.
	if _, err := pool.Exec(ctx, `UPDATE public.core_questions SET clarification = repeat('x', 601) WHERE id = (SELECT core_question_id FROM public.interview_questions WHERE interview_id = $1 LIMIT 1)`, interview); err == nil {
		t.Fatal("601 characters were accepted")
	}
}
