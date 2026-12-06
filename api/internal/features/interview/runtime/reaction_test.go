package runtime

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
)

// reactionDraws is a fixed random source: the silence draw of a clear reaction always speaks and every pool
// draw picks line idx.
func reactionDraws(idx int) func(int) int {
	return func(n int) int {
		if n == 4 {
			return 1
		}
		return idx
	}
}

func declines() *followUpDecider {
	return &followUpDecider{decide: func(domain.FollowUpContext) (domain.FollowUpProposal, error) {
		return domain.FollowUpProposal{Reason: "complete"}, nil
	}}
}

func TestReactionPrefixesTheNextTurn(t *testing.T) {
	clear, probe, neutral := domain.ReactionPool(domain.ReactionClear), domain.ReactionPool(domain.ReactionProbe), domain.ReactionPool(domain.ReactionNeutral)
	tests := []struct {
		name     string
		decider  *followUpDecider
		limit    int32
		wantKind string
		want     string
	}{
		{"clear answer moves on", declines(), 1, "core", clear[2] + " Q2"},
		{"probe before a follow-up", &followUpDecider{}, 1, "follow_up", probe[2] + " " + followUpText(1)},
		{"neutral when follow-ups are off", nil, 0, "core", neutral[2] + " Q2"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), tt.decider, tt.limit, withReactions(reactionDraws(2)))
			c, _, _ := h.connect()
			turn, _ := c.answer(1, "one")
			if turn.Kind != tt.wantKind || turn.Text != tt.want {
				t.Fatalf("turn = %s %q, want %s %q", turn.Kind, turn.Text, tt.wantKind, tt.want)
			}
			if turn.AudioStatus != AudioReady || len(turn.Words) != len(strings.Fields(tt.want)) {
				t.Fatalf("the reaction and the question are one spoken turn: %s with %d words for %q", turn.AudioStatus, len(turn.Words), tt.want)
			}
			c.assertNothingHidden()
		})
	}
}

func TestNoReactionWhenDisabled(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), declines(), 1)
	c, _, _ := h.connect()
	if turn, _ := c.answer(1, "one"); turn.Text != "Q2" {
		t.Fatalf("turn text = %q, want the bare question", turn.Text)
	}
}

func TestReactionIsNeverStored(t *testing.T) {
	repo := newMemoryRepository("Q1", "Q2")
	h := followUpHarness(t, repo, &followUpDecider{}, 1, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	followUp, _ := c.answer(1, "one")
	if !strings.HasPrefix(followUp.Text, domain.ReactionPool(domain.ReactionProbe)[0]) {
		t.Fatalf("follow-up %q carries no reaction", followUp.Text)
	}
	c.answer(2, "one-more")
	turns := repo.storedTurns()
	if len(turns) != 2 || turns[1].Kind != domain.TurnFollowUp || turns[1].Question != followUpText(1) {
		t.Fatalf("stored turns = %+v, want the follow-up exactly as the decider worded it", turns)
	}
}

func TestReactionDoesNotRepeatConsecutively(t *testing.T) {
	neutral := domain.ReactionPool(domain.ReactionNeutral)
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2", "Q3"), nil, 0, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	second, _ := c.answer(1, "one")
	third, _ := c.answer(2, "two")
	if second.Text != neutral[0]+" Q2" || third.Text != neutral[1]+" Q3" {
		t.Fatalf("turns = %q then %q, want line 0 then line 1", second.Text, third.Text)
	}
}

func TestReconnectDeliversTheQuestionWithoutAReaction(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), nil, 0, withReactions(reactionDraws(0)))
	first, _, _ := h.connect()
	spoken, _ := first.answer(1, "one")
	if spoken.Text == "Q2" {
		t.Fatal("the first delivery carries no reaction")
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

func TestLastAnswerCompletesWithoutAReaction(t *testing.T) {
	h := followUpHarness(t, newMemoryRepository("Q1"), declines(), 1, withReactions(reactionDraws(0)))
	c, _, _ := h.connect()
	if turn, open := c.answer(1, "one"); open {
		t.Fatalf("the session stayed open with %q after the last answer", turn.Text)
	}
}

func TestTextOnlyTurnCarriesTheReaction(t *testing.T) {
	synth := tts.NewFake(tts.WithFakeError(tts.ErrUnavailable))
	neutral := domain.ReactionPool(domain.ReactionNeutral)
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), nil, 0, withReactions(reactionDraws(0)), withSynthesizer(synth))
	c, _, _ := h.connect()
	turn, _ := c.answer(1, "one")
	if turn.Text != neutral[0]+" Q2" || turn.AudioStatus != AudioUnavailable || turn.Audio != nil || len(turn.Cues) != 0 {
		t.Fatalf("turn = %+v", turn)
	}
}

func TestTheReactionIsSynthesizedWithTheQuestion(t *testing.T) {
	synth := tts.NewFake(tts.WithFakeWordBoundaries())
	neutral := domain.ReactionPool(domain.ReactionNeutral)
	h := followUpHarness(t, newMemoryRepository("Q1", "Q2"), nil, 0, withReactions(reactionDraws(0)), withSynthesizer(synth))
	c, _, _ := h.connect()
	c.answer(1, "one")
	calls := synth.Calls()
	if len(calls) != 2 || calls[1].Text != neutral[0]+" Q2" {
		t.Fatalf("synthesizer calls = %+v, want one call with the reaction and the question", calls)
	}
}
