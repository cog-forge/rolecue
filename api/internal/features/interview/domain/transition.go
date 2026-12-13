package domain

import "github.com/google/uuid"

// TopicChanged tells whether the interviewer should say a transition line before the next core question
// (KAN-415). prev is the topic key of the last core question asked and next the key of the one about to be
// asked; nil means the topic is unknown (a practice question with no Roadmap topic, a posting question that
// was not copied from the Question Bank). The line is said unless both keys are known and equal: when it
// cannot be told, a neutral line is better than a jump. Follow-ups never reach this check, they share the
// topic of their core question.
func TopicChanged(prev, next *uuid.UUID) bool {
	if prev == nil || next == nil {
		return true
	}
	return *prev != *next
}
