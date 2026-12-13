package runtime

import "github.com/cog-forge/rolecue/api/internal/features/interview/domain"

// leadState is the state of the line the interviewer says before a turn that follows a new answer (KAN-415).
// A core question on a different or unknown topic is introduced by a transition line, which replaces the
// reaction of that turn: one lead-in per turn. Every other turn keeps the state its follow-up decision gave.
// A restored question was delivered before, so it never gets a line, and a follow-up shares its core
// question's topic.
func leadState(d domain.Delivery, decided domain.ReactionState) domain.ReactionState {
	if d.TopicChanged && d.Question != nil && d.Question.Kind == domain.TurnCore && !d.RestoredQuestion {
		return domain.ReactionTransition
	}
	return decided
}
