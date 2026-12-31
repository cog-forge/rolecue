package domain

import "slices"

// ReactionState is how the interviewer takes a Candidate's answer before the next turn: the short spoken
// reaction comes from a fixed pool per state. The state follows the follow-up decision, so no extra model
// call is made, and the reaction never judges the answer: it says what the interviewer does next, never
// that the answer was right or wrong.
type ReactionState string

const (
	// ReactionClear: the decider found the answer clear enough and the interview moves on.
	ReactionClear ReactionState = "clear"
	// ReactionProbe: a follow-up question comes next.
	ReactionProbe ReactionState = "probe"
	// ReactionNeutral: no follow-up was asked for another reason (off, limit reached, budget spent, a failed
	// or invalid decision), so nothing is implied about the answer.
	ReactionNeutral ReactionState = "neutral"
	// ReactionTransition (KAN-415): the next core question is on a different or unknown topic. It replaces
	// the reaction of that turn (one lead-in per turn) and is never silent.
	ReactionTransition ReactionState = "transition"
)

// clearSilenceDraws is the range of the draw that keeps a clear reaction occasionally silent: a zero draw
// is silence, so a clear answer is acknowledged on three of four turns.
const clearSilenceDraws = 4

// The pools are fixed English lines (the interview is conducted in English): one short sentence, no
// question mark, no praise or score. They are spoken before the next question, so each reads on its own.
var reactionPools = map[ReactionState][]string{
	ReactionClear: {
		"Okay, that's clear.",
		"Got it, thank you.",
		"That makes sense.",
		"Thanks, I can follow that.",
		"Understood, thank you.",
		"Okay, I see your approach.",
		"Thanks for walking me through that.",
		"I see, thank you.",
		"Alright, that's helpful.",
		"Okay, thanks for explaining.",
		"Okay, I follow you.",
		"That gives me a clear picture.",
		"Thank you for sharing that with me.",
		"Thanks, I can picture that now.",
		"Okay, I can follow the reasoning there.",
		"I appreciate you walking me through that.",
	},
	ReactionProbe: {
		"Let me dig into that a little.",
		"I'd like to go deeper on that.",
		"Thanks. I want to understand that part better.",
		"Let me ask a bit more about that.",
		"Okay, let me follow up on that.",
		"Interesting, let me probe that a little.",
		"Thanks, I'd like a few more details.",
		"Let me pick up on one point there.",
		"I'd like to explore that a bit further.",
		"Okay, one more thing on that.",
		"Let's stay with that for a moment.",
		"I'd like to hear more about that.",
		"Let's explore that together a bit more.",
		"I'm curious about one part of that.",
	},
	ReactionNeutral: {
		"Okay, thank you.",
		"Thanks, let's move on.",
		"Alright, let's continue.",
		"Thank you, let's go on.",
		"Got it, let's keep going.",
		"Okay, moving on.",
		"Thanks, let's take the next one.",
		"Alright, thanks for that.",
		"Let's take the next one together.",
		"Thanks, here's the next one.",
		"I appreciate it. Let's continue.",
		"Okay, let's look at another question.",
	},
	// Each line reads on its own, as it stands in for the reaction, and claims no more than "the next area":
	// the topic may merely be unknown.
	ReactionTransition: {
		"Alright, let's move on to the next area.",
		"Thanks. Let's turn to another topic.",
		"Okay, I'd like to switch gears now.",
		"Alright, let's look at something new.",
		"Thank you. Now for the next topic.",
		"Alright, changing direction a little.",
		"Okay, let's shift to another subject.",
		"Thanks for that. Moving on to the next area.",
		"Thanks. Let's look at something different together.",
		"Okay, now I'm curious about another area.",
		"Thank you. Let's talk about something else.",
	},
}

// ReactionPool returns a copy of the lines of a state; nil for an unknown state.
func ReactionPool(state ReactionState) []string {
	return slices.Clone(reactionPools[state])
}

// PickReaction chooses the reaction to speak, or "" for none. intn returns a number in [0, n). A clear
// reaction first draws intn(4): zero keeps the turn silent. The line is then drawn from the pool, and one
// equal to last (the line spoken on the previous turn) moves on to the next, so a line is never spoken
// twice in a row.
func PickReaction(state ReactionState, last string, intn func(n int) int) string {
	pool := reactionPools[state]
	if len(pool) == 0 {
		return ""
	}
	if state == ReactionClear && intn(clearSilenceDraws) == 0 {
		return ""
	}
	idx := intn(len(pool))
	if pool[idx] == last {
		idx = (idx + 1) % len(pool)
	}
	return pool[idx]
}
