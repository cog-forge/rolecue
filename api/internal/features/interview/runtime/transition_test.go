package runtime

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

func TestLeadStateOnlyForAFreshCoreQuestionOnANewTopic(t *testing.T) {
	core := &domain.AskedQuestion{Kind: domain.TurnCore}
	followUp := &domain.AskedQuestion{Kind: domain.TurnFollowUp}
	tests := []struct {
		name string
		d    domain.Delivery
		want domain.ReactionState
	}{
		{"changed topic", domain.Delivery{TopicChanged: true, Question: core}, domain.ReactionTransition},
		{"same topic keeps the decision", domain.Delivery{Question: core}, domain.ReactionClear},
		{"a follow-up never gets one", domain.Delivery{TopicChanged: true, Question: followUp}, domain.ReactionClear},
		{"a restored question never gets one", domain.Delivery{TopicChanged: true, Question: core, RestoredQuestion: true}, domain.ReactionClear},
		{"no question", domain.Delivery{TopicChanged: true}, domain.ReactionClear},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := leadState(tc.d, domain.ReactionClear); got != tc.want {
				t.Fatalf("leadState = %q, want %q", got, tc.want)
			}
		})
	}
}

func topicRepository(changes map[int32]bool, questions ...string) *memoryRepository {
	repo := newMemoryRepository(questions...)
	repo.topicChanges = changes
	return repo
}

func TestTransitionReplacesTheReactionOnANewTopic(t *testing.T) {
	transition := domain.ReactionPool(domain.ReactionTransition)
	repo := topicRepository(map[int32]bool{2: true}, "Q1", "Q2")
	h := followUpHarness(t, repo, declines(), 1, withReactions(reactionDraws(2)))
	c, _, _ := h.connect()
	turn, _ := c.answer(1, "one")
	want := transition[2] + " Q2"
	if turn.Kind != "core" || turn.Text != want {
		t.Fatalf("turn = %s %q, want core %q", turn.Kind, turn.Text, want)
	}
	if turn.AudioStatus != AudioReady || len(turn.Words) != len(strings.Fields(want)) {
		t.Fatalf("the transition and the question are one spoken turn: %s with %d words for %q", turn.AudioStatus, len(turn.Words), want)
	}
	c.assertNothingHidden()
}

func TestSameTopicKeepsTheReaction(t *testing.T) {
	clear := domain.ReactionPool(domain.ReactionClear)
	h := followUpHarness(t, topicRepository(nil, "Q1", "Q2"), declines(), 1, withReactions(reactionDraws(2)))
	c, _, _ := h.connect()
	if turn, _ := c.answer(1, "one"); turn.Text != clear[2]+" Q2" {
		t.Fatalf("turn = %q, want the clear reaction", turn.Text)
	}
}

func TestAFollowUpOnTheSameTopicIsNotATransition(t *testing.T) {
	probe := domain.ReactionPool(domain.ReactionProbe)
	repo := topicRepository(map[int32]bool{2: true}, "Q1", "Q2")
	h := followUpHarness(t, repo, &followUpDecider{}, 1, withReactions(reactionDraws(2)))
	c, _, _ := h.connect()
	turn, _ := c.answer(1, "one")
	if turn.Kind != "follow_up" || turn.Text != probe[2]+" "+followUpText(1) {
		t.Fatalf("turn = %s %q, want the follow-up behind a probe reaction", turn.Kind, turn.Text)
	}
	// The core question that follows the follow-up still changes topic.
	next, _ := c.answer(2, "one-more")
	transition := domain.ReactionPool(domain.ReactionTransition)
	if next.Kind != "core" || next.Text != transition[2]+" Q2" {
		t.Fatalf("turn = %s %q, want Q2 behind a transition", next.Kind, next.Text)
	}
}

func TestTransitionIsNeverStoredAndNeverRepeatsConsecutively(t *testing.T) {
	transition := domain.ReactionPool(domain.ReactionTransition)
	repo := topicRepository(map[int32]bool{2: true, 3: true}, "Q1", "Q2", "Q3")
	h := followUpHarness(t, repo, nil, 0, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	second, _ := c.answer(1, "one")
	third, _ := c.answer(2, "two")
	if second.Text != transition[0]+" Q2" || third.Text != transition[1]+" Q3" {
		t.Fatalf("turns = %q then %q, want line 0 then line 1", second.Text, third.Text)
	}
	c.answer(3, "three")
	for _, turn := range repo.storedTurns() {
		for _, line := range transition {
			if strings.Contains(turn.Question, line) || strings.Contains(turn.Answer, line) {
				t.Fatalf("stored turn %+v holds a transition line", turn)
			}
		}
	}
	if got := len(repo.storedTurns()); got != 3 {
		t.Fatalf("stored %d turns, want the 3 answers only", got)
	}
}

func TestReconnectAfterATransitionDeliversTheBareQuestion(t *testing.T) {
	repo := topicRepository(map[int32]bool{2: true}, "Q1", "Q2")
	h := followUpHarness(t, repo, nil, 0, withReactions(reactionDraws(0)))
	first, _, _ := h.connect()
	spoken, _ := first.answer(1, "one")
	if spoken.Text == "Q2" {
		t.Fatal("the first delivery carries the transition")
	}
	first.listen("played-q2", spoken.Position)
	_ = first.ws.NetConn().Close()

	second := h.dial()
	second.expect(TypeSessionSync, nil)
	var again InterviewerTurn
	second.expect(TypeInterviewerTurn, &again)
	if again.Text != "Q2" {
		t.Fatalf("turn after reconnect = %q, want the bare question", again.Text)
	}
}

func TestNoTransitionWhenReactionsAreOff(t *testing.T) {
	repo := topicRepository(map[int32]bool{2: true}, "Q1", "Q2")
	h := followUpHarness(t, repo, declines(), 1)
	c, _, _ := h.connect()
	if turn, _ := c.answer(1, "one"); turn.Text != "Q2" {
		t.Fatalf("turn = %q, want the bare question", turn.Text)
	}
}

func TestTransitionCuesCoverTheLeadThenTheQuestion(t *testing.T) {
	transition := domain.ReactionPool(domain.ReactionTransition)
	repo := topicRepository(map[int32]bool{2: true}, "Q1", "Q2")
	h := followUpHarness(t, repo, nil, 0, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	turn, _ := c.answer(1, "one")
	if len(turn.Cues) == 0 || turn.Cues[0].OffsetMs != 0 {
		t.Fatalf("cues = %+v, want a first cue at the start of the line", turn.Cues)
	}
	if want := transition[0] + " Q2"; turn.Text != want {
		t.Fatalf("turn = %q, want %q", turn.Text, want)
	}
}
