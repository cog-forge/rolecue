//go:build integration

package tests

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
)

// TestDeliveryReportsATopicChangeWithoutWritingAnything proves KAN-415's read: the first core question never
// changes topic, a question on the same topic does not, a different or unknown topic does, a restored question
// does not, and reading it stores nothing (the snapshot, the stored turns and the delivery marks stay as they were).
func TestDeliveryReportsATopicChangeWithoutWritingAnything(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc := newService(t, pool, 3)

	t.Run("practice uses the Roadmap topic", func(t *testing.T) {
		candidate := s.user("candidate")
		s.wallet(candidate, 10)
		profile, _ := s.confirmedProfile(candidate, 3)
		topics, _ := s.roadmapOf(profile, "ready", 0, 0)
		session, _, err := svc.Create(ctx, candidate, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile})
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
		asked := s.snapshot(session.ID)
		// Questions 1 and 2 share topic A, question 3 is on topic B.
		for i, topic := range []uuid.UUID{topics[0], topics[0], topics[1]} {
			s.exec(`UPDATE public.core_questions SET roadmap_item_id = $1 WHERE id = $2`, topic, asked[i])
		}

		deliver := func(want bool, label string) domain.Delivery {
			t.Helper()
			d, err := svc.Deliver(ctx, candidate, "candidate", session.ID)
			if err != nil {
				t.Fatalf("%s: Deliver: %v", label, err)
			}
			if d.TopicChanged != want {
				t.Fatalf("%s: TopicChanged = %v, want %v", label, d.TopicChanged, want)
			}
			return d
		}
		deliver(false, "first question")
		if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 1, "one"); err != nil {
			t.Fatal(err)
		}
		deliver(false, "same topic")
		if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 2, "two"); err != nil {
			t.Fatal(err)
		}
		before := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, session.ID)
		deliver(true, "different topic")
		deliver(false, "the same question delivered again")
		if after := s.count(`SELECT count(*) FROM public.conversation_turns WHERE interview_id = $1`, session.ID); after != before {
			t.Fatalf("turns %d -> %d: reading a topic change must store nothing", before, after)
		}
		if got := s.snapshot(session.ID); len(got) != len(asked) || got[0] != asked[0] || got[1] != asked[1] || got[2] != asked[2] {
			t.Fatalf("snapshot changed: %v -> %v", asked, got)
		}
	})

	t.Run("practice with an unmapped question counts as a change", func(t *testing.T) {
		candidate := s.user("candidate")
		s.wallet(candidate, 10)
		profile, _ := s.confirmedProfile(candidate, 2)
		topics, _ := s.roadmapOf(profile, "ready", 0)
		session, _, err := svc.Create(ctx, candidate, "candidate", domain.CreateInput{Type: domain.TypePractice, RoleProfileID: &profile})
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
		asked := s.snapshot(session.ID)
		s.exec(`UPDATE public.core_questions SET roadmap_item_id = $1 WHERE id = $2`, topics[0], asked[0])
		if _, err := svc.Deliver(ctx, candidate, "candidate", session.ID); err != nil {
			t.Fatal(err)
		}
		if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 1, "one"); err != nil {
			t.Fatal(err)
		}
		d, err := svc.Deliver(ctx, candidate, "candidate", session.ID)
		if err != nil {
			t.Fatal(err)
		}
		if !d.TopicChanged {
			t.Fatal("an unmapped question must count as a change")
		}
	})

	t.Run("recruitment uses the Question Bank topic", func(t *testing.T) {
		candidate := s.user("candidate")
		recruiter, posting, bank := s.openPosting(slotOf(2), 3)
		application := s.eligibleApplication(posting, candidate)
		session, _, err := svc.Create(ctx, candidate, "candidate", recruitmentInput(application))
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
		asked := s.snapshot(session.ID)
		bankTopic := uuid.New()
		s.exec(`INSERT INTO public.question_topics (id, depth, slug, name, path) VALUES ($1, 1, $2, 'KAN-415 test topic', $3)`,
			bankTopic, "kan415-"+bankTopic.String(), "/kan415-"+bankTopic.String())
		t.Cleanup(func() { s.exec(`DELETE FROM public.question_topics WHERE id = $1`, bankTopic) })
		// Questions 1 and 2 were copied from Bank questions on the same topic; question 3 was written for the posting.
		for i := 0; i < 2; i++ {
			source := uuid.New()
			s.exec(`INSERT INTO public.reusable_questions (id, owner_id, content, normalized_hash, topic_id)
				VALUES ($1, $2, $3, $4, $5)`, source, recruiter, "bank question "+source.String(), repeatHex(source), bankTopic)
			s.exec(`UPDATE public.core_questions SET source_bank_question_id = $1 WHERE id = $2`, source, asked[i])
		}
		_ = bank
		deliver := func(want bool, label string) {
			t.Helper()
			d, err := svc.Deliver(ctx, candidate, "candidate", session.ID)
			if err != nil {
				t.Fatalf("%s: Deliver: %v", label, err)
			}
			if d.TopicChanged != want {
				t.Fatalf("%s: TopicChanged = %v, want %v", label, d.TopicChanged, want)
			}
		}
		deliver(false, "first question")
		if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 1, "one"); err != nil {
			t.Fatal(err)
		}
		deliver(false, "same Bank topic")
		if _, err := svc.AppendTurn(ctx, candidate, "candidate", session.ID, 2, "two"); err != nil {
			t.Fatal(err)
		}
		deliver(true, "a question with no Bank topic")
	})
}

// repeatHex is a 64-character hex string made from an id, for the unique hash column.
func repeatHex(id uuid.UUID) string {
	h := id.String()
	out := ""
	for len(out) < 64 {
		out += h
	}
	return out[:64]
}
