package domain

import "time"

// DraftCheckTimeout bounds the AI check of a draft, fallback providers included. The Recruiter waits for it
// before the posting is saved, and the posting is saved without it when the time runs out.
const DraftCheckTimeout = 20 * time.Second

// Fields a DraftIssue can be about.
const (
	DraftRequirement    = "requirement"
	DraftSeniority      = "seniority_level"
	DraftNote           = "refinement_note"
	DraftSalary         = "salary"
	DraftLocation       = "location"
	DraftEmploymentType = "employment_type"
)

// Draft is a posting the Recruiter filled in and has not saved yet, as the AI check reads it.
type Draft struct {
	Title          string
	SeniorityLevel Level
	Requirements   []PostingRequirement
	RefinementNote string
	Location       *string
	EmploymentType *string
	SalaryMin      *int32
	SalaryMax      *int32
	SalaryCurrency string
	RawText        string
}

// DraftIssue is one remark of the AI about a draft. It never blocks a save.
type DraftIssue struct {
	Field string `json:"field" enums:"requirement,seniority_level,refinement_note,salary,location,employment_type"`
	// Requirement is the name of the requirement, as sent; only for field "requirement".
	Requirement string `json:"requirement,omitempty"`
	// JDLevel is the level the JD describes; only for seniority_level.
	JDLevel Level `json:"jd_level,omitempty" enums:"intern,junior,mid,senior,lead"`
	// JDValue is what the JD says instead, word for word; only for seniority_level, salary, location and
	// employment_type, and empty when the AI gave no exact quote.
	JDValue string `json:"jd_value,omitempty"`
	// Reason and Suggestion are written by the AI in the requested language; only for requirement and
	// refinement_note.
	Reason     string `json:"reason,omitempty"`
	Suggestion string `json:"suggestion,omitempty"`
}

// DraftCheck lists the remarks; an empty list means the AI found nothing to change.
type DraftCheck struct {
	Issues []DraftIssue `json:"issues"`
}
