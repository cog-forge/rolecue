package domain

import "github.com/google/uuid"

// Kinds of a QuestionInputChange.
const (
	ChangeProfession     = "profession"
	ChangeDomain         = "domain"
	ChangeSeniority      = "seniority_level"
	ChangeTechnology     = "technology"
	ChangeResponsibility = "responsibility"
	ChangeFocus          = "focus"
)

// QuestionInputs is what the interview questions of a posting are written from.
type QuestionInputs struct {
	Title          string
	SeniorityLevel Level
	Requirements   []PostingRequirement
	RefinementNote string
	RawText        string
}

// PostingQuestion is a question the posting already has.
type PostingQuestion struct {
	ID      uuid.UUID
	Content string
}

// QuestionInputChange is one change that matters for the questions. Before is empty for something new, After
// for something that is gone.
type QuestionInputChange struct {
	Kind   string `json:"kind" enums:"profession,domain,seniority_level,technology,responsibility,focus"`
	Before string `json:"before"`
	After  string `json:"after"`
	// Reason is written by the AI in the requested language.
	Reason string `json:"reason,omitempty"`
}

// QuestionImpact says what an unsaved edit means for the posting's questions. Both lists are empty when the
// questions still fit. It only advises: the Recruiter decides what happens to the questions.
type QuestionImpact struct {
	Changes []QuestionInputChange `json:"changes"`
	// OutdatedQuestionIDs are the questions that no longer fit the edited posting.
	OutdatedQuestionIDs []uuid.UUID `json:"outdated_question_ids"`
}
