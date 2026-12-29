package domain

import (
	"time"

	"github.com/google/uuid"
)

// BoardPosting is one open Job Posting on the Candidate job board. It deliberately has no field for
// the question bank, evaluation weights, interview capacity or funding, the reject reason or the
// required avatar/voice: Candidates never see them.
type BoardPosting struct {
	ID             uuid.UUID  `json:"id"`
	Title          string     `json:"title"`
	CompanyName    *string    `json:"company_name"`
	Location       *string    `json:"location"`
	EmploymentType *string    `json:"employment_type"`
	SalaryMin      *int32     `json:"salary_min"`
	SalaryMax      *int32     `json:"salary_max"`
	SalaryCurrency string     `json:"salary_currency" enums:"USD,VND"`
	SeniorityLevel string     `json:"seniority_level" enums:"intern,junior,mid,senior,lead"`
	CreatedAt      time.Time  `json:"created_at"`
	PublishedAt    *time.Time `json:"published_at"`
	// TopSkills previews up to five required requirement names, in the order the detail lists them;
	// RequiredSkillCount is the full number of required requirements.
	TopSkills          []string `json:"top_skills"`
	RequiredSkillCount int64    `json:"required_skill_count"`
}

// MaxTopSkills is how many required requirement names a posting card previews.
const MaxTopSkills = 5

// BoardRequirement is one requirement the Recruiter confirmed for the posting.
type BoardRequirement struct {
	Name   string `json:"name"`
	Target string `json:"target"`
	Type   string `json:"type" enums:"required,preferred"`
}

// BoardPostingDetail is the public content of an open Job Posting. RawText is the JD text.
// AlreadyApplied tells the Candidate whether they have an Application for it, and ApplicationID
// names that Application so the board can link to it.
type BoardPostingDetail struct {
	BoardPosting
	CompanyWebsite *string `json:"company_website"`
	// PostedBy is the display name of the Recruiter who posted it, so a Candidate can see who is hiring.
	PostedBy             *string            `json:"posted_by"`
	InterviewDuration    *int32             `json:"interview_duration"`
	InterviewWindowHours int32              `json:"interview_window_hours"`
	RawText              string             `json:"raw_text"`
	JDDocumentURL        *string            `json:"jd_document_url"`
	Requirements         []BoardRequirement `json:"requirements"`
	AlreadyApplied       bool               `json:"already_applied"`
	ApplicationID        *uuid.UUID         `json:"application_id"`
}

// BoardRecord is what the repository returns for one posting. A posting created before PDF upload
// has no StoredText: its ContentPath holds the JD as a plain-text object, which the service reads.
type BoardRecord struct {
	BoardPostingDetail
	ContentPath string
	StoredText  *string
}

// BoardFilter narrows the job board. A nil field means "no filter". Search and Location are matched
// as substrings of the title and location; EmploymentType must match the whole value. Case is
// ignored everywhere. Salary amounts are never converted: MinSalary and the salary_desc order need a
// SalaryCurrency, so only amounts of one currency are compared.
type BoardFilter struct {
	PublishedFrom  *time.Time
	PublishedTo    *time.Time
	Search         *string
	Location       *string
	EmploymentType *string
	SeniorityLevel *string
	SalaryCurrency *string
	MinSalary      *int32
	Sort           string
	Limit          int32
	Offset         int32
}
