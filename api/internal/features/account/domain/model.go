// Package domain holds the account erasure (KAN-280) and data export (KAN-282) contracts.
package domain

import (
	"time"

	"github.com/google/uuid"
)

// ErasureConfirmation is the word a caller may send as the required confirmation. The account's own
// email address (any case) is accepted too.
const ErasureConfirmation = "DELETE"

// ExportLinkTTL is how long the presigned CV and recording links of an export stay valid.
const ExportLinkTTL = 15 * time.Minute

// Tombstone replaces the text of a conversation turn when its owner erases the account.
const Tombstone = "[deleted]"

// RecentSignInWindow is how fresh the sign-in of an account with neither a password nor an authenticator
// must be to erase it.
const RecentSignInWindow = 10 * time.Minute

// ErasureRequest is the body of DELETE /account.
type ErasureRequest struct {
	// Confirm must be "DELETE" or the account's email address.
	Confirm string `json:"confirm"`
	// Password is the current password; TOTPCode a current authenticator code. An account that has either
	// must send one of them.
	Password string `json:"password,omitempty"`
	TOTPCode string `json:"totp_code,omitempty"`
	// ForfeitBalance agrees to lose the coins left in the wallet.
	ForfeitBalance bool `json:"forfeit_balance,omitempty"`
}

// ErasureRequirements tells the signed-in user what erasing the account will ask for.
type ErasureRequirements struct {
	HasPassword bool `json:"has_password"`
	HasTOTP     bool `json:"has_totp"`
	// RecentSignIn is whether the sign-in is newer than RecentSignInWindow; it matters when there is neither.
	RecentSignIn   bool  `json:"recent_sign_in"`
	WalletBalance  int32 `json:"wallet_balance"`
	PendingPayment bool  `json:"pending_payment"`
}

// Identity is the identity row the service decides on.
type Identity struct {
	ID    uuid.UUID
	Email string
	Role  string
}

// ErasureBlockers counts what blocks an erasure. Counts only; no titles or names leave the repository.
type ErasureBlockers struct {
	OpenPostings           int64
	ApplicationsInProgress int64
}

// None reports whether nothing blocks the erasure.
func (w ErasureBlockers) None() bool { return w.OpenPostings == 0 && w.ApplicationsInProgress == 0 }

// DownloadLink is a short-lived read link. It is a bearer grant: do not log it.
type DownloadLink struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expires_at"`
}

// DataExport is the owner's data package.
type DataExport struct {
	GeneratedAt time.Time `json:"generated_at"`
	// LinkTTLSeconds is the lifetime of every download link in the package.
	LinkTTLSeconds int                 `json:"link_ttl_seconds"`
	Profile        ExportProfile       `json:"profile"`
	RoleProfiles   []ExportRoleProfile `json:"role_profiles,omitempty"`
	Applications   []ExportApplication `json:"applications,omitempty"`
	// InterviewSetups are the Candidate's saved pre-interview setups (KAN-231).
	InterviewSetups []ExportInterviewSetup `json:"interview_setups,omitempty"`
	Interviews      []ExportInterview      `json:"interviews,omitempty"`
	Postings        []ExportPosting        `json:"job_postings,omitempty"`
	// QuestionBank holds a Recruiter's private reusable Question Bank items (WS-1A).
	QuestionBank []ExportRecruiterQuestion `json:"question_bank,omitempty"`
	// PracticeQuestionBank holds a Candidate's private practice questions (Phase 5), strictly omitting rubric_id and expected_answer.
	PracticeQuestionBank []ExportCandidateQuestion `json:"practice_question_bank,omitempty"`
	// Wallet, Avatars and MarketplaceListings are the account's own, for both roles: deleting the account loses them.
	Wallet              ExportWallet    `json:"wallet"`
	Avatars             []ExportAvatar  `json:"avatars"`
	MarketplaceListings []ExportListing `json:"marketplace_listings"`
}

// ExportWallet is the coin balance and every payment and coin movement behind it.
type ExportWallet struct {
	BalanceCoins int32               `json:"balance_coins"`
	Transactions []ExportTransaction `json:"transactions"`
}

// ExportTransaction is one payment or coin movement seen from the account's side. The other person of a trade is
// never named.
type ExportTransaction struct {
	ID        uuid.UUID `json:"id"`
	Direction string    `json:"direction" enums:"in,out"`
	// Coins moved, for a top-up as well; PriceUSDCents is the money paid for a top-up.
	Coins         int32     `json:"coins"`
	Status        string    `json:"status"`
	Description   *string   `json:"description"`
	OrderCode     *string   `json:"order_code,omitempty"`
	PriceUSDCents *int64    `json:"price_usd_cents,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
}

// ExportAvatar is one avatar in the account's inventory; Purchased when someone else made it.
type ExportAvatar struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Personality string    `json:"personality"`
	Purchased   bool      `json:"purchased"`
	CreatedAt   time.Time `json:"created_at"`
}

// ExportListing is a Marketplace listing the account wrote.
type ExportListing struct {
	ID                 uuid.UUID `json:"id"`
	Title              string    `json:"title"`
	Description        *string   `json:"description"`
	DefaultPersonality string    `json:"default_personality"`
	PriceCoins         int32     `json:"price_coins"`
	Status             string    `json:"status"`
	RightsNote         string    `json:"rights_note"`
	ReviewNote         *string   `json:"review_note,omitempty"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

// ExportProfile is the account's own profile data.
type ExportProfile struct {
	ID             uuid.UUID `json:"id"`
	Email          string    `json:"email"`
	FullName       string    `json:"full_name"`
	Role           string    `json:"role" enums:"candidate,recruiter"`
	Image          *string   `json:"image"`
	CompanyName    *string   `json:"company_name,omitempty"`
	CompanyWebsite *string   `json:"company_website,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

// ExportRoleProfile is a Candidate's own Role Profile (practice target).
type ExportRoleProfile struct {
	ID        uuid.UUID `json:"id"`
	Title     string    `json:"title"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
	// Roadmap is the Profile's Learning Roadmap (KAN-356): its topics and the practice answers linked to them.
	Roadmap *ExportRoadmap `json:"roadmap,omitempty"`
	// Goal is the Candidate's practice goal attached to this Role Profile.
	Goal *ExportCandidateGoal `json:"goal,omitempty"`
}

// ExportCandidateGoal is a Candidate's practice goal for a Role Profile.
type ExportCandidateGoal struct {
	WeeklySessionsTarget int32       `json:"weekly_sessions_target"`
	TargetScore          float64     `json:"target_score"`
	TargetDate           *string     `json:"target_date,omitempty"`
	PriorityItemIDs      []uuid.UUID `json:"priority_item_ids"`
	CreatedAt            time.Time   `json:"created_at"`
	UpdatedAt            time.Time   `json:"updated_at"`
}

// ExportRoadmap is the Learning Roadmap of one Role Profile. It holds structure and links only: the practice
// transcripts and criterion results are in the interviews part of the package, so nothing is exported twice, and
// the bank's questions, expected answers and rubrics are never part of it. Recruitment results never are.
type ExportRoadmap struct {
	GenerationStatus string                `json:"generation_status" enums:"pending,generating,ready,failed"`
	Topics           []ExportRoadmapTopic  `json:"topics"`
	Results          []ExportRoadmapResult `json:"results"`
}

// ExportRoadmapTopic is one topic of the Roadmap, in display order.
type ExportRoadmapTopic struct {
	ID          uuid.UUID `json:"id"`
	Title       string    `json:"title"`
	Description *string   `json:"description"`
	Position    int32     `json:"position"`
}

// ExportRoadmapResult links one answered practice question to the topic it counts for. InterviewID and
// QuestionNumber identify the answer inside the interviews part of the package. Score is the Barem question score,
// null for a question that was shown and not answered.
type ExportRoadmapResult struct {
	TopicID        uuid.UUID `json:"topic_id"`
	InterviewID    uuid.UUID `json:"interview_id"`
	QuestionNumber int32     `json:"question_number"`
	Score          *float64  `json:"score"`
	LinkedAt       time.Time `json:"linked_at"`
}

// ExportInterviewSetup is one saved setup of the Candidate: the avatar, voice and room chosen for a practice
// Role Profile, or the room chosen for an Application. Exactly one of RoleProfileID and ApplicationID is set. A
// recruitment setup has no avatar or voice of its own (the Recruiter's locked ones are not the Candidate's data).
type ExportInterviewSetup struct {
	ID            uuid.UUID  `json:"id"`
	Type          string     `json:"type" enums:"practice,recruitment"`
	RoleProfileID *uuid.UUID `json:"role_profile_id"`
	ApplicationID *uuid.UUID `json:"application_id"`
	AvatarID      *uuid.UUID `json:"avatar_id"`
	VoiceID       *uuid.UUID `json:"voice_id"`
	Environment   *string    `json:"environment"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

// ExportApplication is one of the Candidate's Applications. CV is a 15-minute link to the uploaded CV.
type ExportApplication struct {
	ID                uuid.UUID     `json:"id"`
	JobPostingTitle   string        `json:"job_posting_title"`
	Status            string        `json:"status"`
	RejectReason      *string       `json:"reject_reason"`
	InterviewDeadline *time.Time    `json:"interview_deadline"`
	CreatedAt         time.Time     `json:"created_at"`
	UpdatedAt         time.Time     `json:"updated_at"`
	CV                *DownloadLink `json:"cv"`
	// CVKey is the storage key the service turns into CV. It never reaches the response.
	CVKey *string `json:"-"`
}

// ExportInterview is one interview of the Candidate. Score, ScoreOutcome, Feedback, Scores and Criteria are
// filled only for practice interviews: a recruitment Candidate's result is the Recruiter's to announce, so the export
// shows what the report view shows and no more.
type ExportInterview struct {
	ID            uuid.UUID  `json:"id"`
	Type          string     `json:"type" enums:"practice,recruitment"`
	ApplicationID *uuid.UUID `json:"application_id"`
	StartedAt     time.Time  `json:"started_at"`
	CompletedAt   *time.Time `json:"completed_at"`
	EndReason     *string    `json:"end_reason"`
	// Score is the weighted overall with two decimals; omitted when withheld (see ScoreOutcome).
	Score *float64 `json:"overall_score,omitempty"`
	// ScoreOutcome is complete, partial or withheld for a rubric-graded practice interview.
	ScoreOutcome *string           `json:"score_outcome,omitempty"`
	Feedback     *string           `json:"feedback,omitempty"`
	Turns        []ExportTurn      `json:"turns"`
	Scores       []ExportScore     `json:"scores,omitempty"`
	Criteria     []ExportCriterion `json:"criteria,omitempty"`
	Recording    *DownloadLink     `json:"recording"`
	// RecordKey is the storage key of a ready recording; the service turns it into Recording.
	RecordKey *string `json:"-"`
}

// ExportTurn is one question and the Candidate's answer.
type ExportTurn struct {
	Position int32   `json:"position"`
	Kind     string  `json:"kind" enums:"core,follow_up"`
	Question string  `json:"question"`
	Answer   *string `json:"answer"`
	// Heard is what speech-to-text heard, only when the Candidate edited the answer before sending it.
	Heard      *string              `json:"heard,omitempty"`
	Feedback   *string              `json:"feedback,omitempty"`
	AskedAt    *time.Time           `json:"asked_at"`
	AnsweredAt *time.Time           `json:"answered_at"`
	Telemetry  *ExportTurnTelemetry `json:"telemetry,omitempty"`
}

// ExportTurnTelemetry holds per-turn practice telemetry (omitted for recruitment interviews).
type ExportTurnTelemetry struct {
	InputMode          string `json:"input_mode"`
	SpeakingDurationMs *int32 `json:"speaking_duration_ms,omitempty"`
	ClientThinkingMs   *int32 `json:"client_thinking_ms,omitempty"`
	RetakeCount        int32  `json:"retake_count"`
	ReplaceCount       int32  `json:"replace_count"`
	AppendCount        int32  `json:"append_count"`
	RepeatCount        int32  `json:"repeat_count"`
	NudgeCount         int32  `json:"nudge_count"`
	LowConfidence      bool   `json:"low_confidence"`
	WasHeld            bool   `json:"was_held"`
	HadReconnect       bool   `json:"had_reconnect"`
	WordCount          int32  `json:"word_count"`
}

// ExportScore is one session metric of a practice interview. Score is null for a weighted metric no graded
// question assessed; Weight is the weight the overall used (null for an evaluation made before rubric
// grading, whose Evidence is the legacy metric quote).
type ExportScore struct {
	Metric   string   `json:"metric"`
	Score    *float64 `json:"score"`
	Weight   *float64 `json:"weight"`
	Evidence *string  `json:"evidence"`
}

// ExportCriterion is one graded rubric criterion of a practice interview (KAN-335): the points the
// Candidate's answer to one core question earned, the quote they rest on and the feedback.
type ExportCriterion struct {
	QuestionPosition int32   `json:"question_position"`
	Criterion        string  `json:"criterion"`
	Metric           string  `json:"metric"`
	Points           int32   `json:"points"`
	MaxPoints        int32   `json:"max_points"`
	Evidence         *string `json:"evidence"`
	Feedback         *string `json:"feedback"`
}

// ExportPosting is one of a Recruiter's own Job Postings.
type ExportPosting struct {
	ID             uuid.UUID            `json:"id"`
	Title          string               `json:"title"`
	Status         string               `json:"status"`
	Location       *string              `json:"location"`
	EmploymentType *string              `json:"employment_type"`
	SalaryMin      *int32               `json:"salary_min"`
	SalaryMax      *int32               `json:"salary_max"`
	SalaryCurrency string               `json:"salary_currency"`
	CreatedAt      time.Time            `json:"created_at"`
	PublishedAt    *time.Time           `json:"published_at"`
	Goal           *ExportRecruiterGoal `json:"goal,omitempty"`
}

// ExportRecruiterGoal is a Recruiter's hiring goal for a Job Posting.
type ExportRecruiterGoal struct {
	TargetHires        int32     `json:"target_hires"`
	TargetDeadline     string    `json:"target_deadline"`
	MinScoreThreshold  float64   `json:"min_score_threshold"`
	TargetApplications *int32    `json:"target_applications,omitempty"`
	TargetInterviewed  *int32    `json:"target_interviewed,omitempty"`
	TargetQualified    *int32    `json:"target_qualified,omitempty"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

// ExportRecruiterQuestion is one question in a Recruiter's private reusable Question Bank (WS-1A).
type ExportRecruiterQuestion struct {
	ID             uuid.UUID  `json:"id"`
	SourceType     string     `json:"source_type"`
	Content        string     `json:"content"`
	Tags           []string   `json:"tags"`
	LevelID        *uuid.UUID `json:"level_id"`
	Difficulty     *string    `json:"difficulty"`
	RubricID       *uuid.UUID `json:"rubric_id"`
	ExpectedAnswer *string    `json:"expected_answer"`
	IsActive       bool       `json:"is_active"`
	ImportCount    int32      `json:"import_count"`
	LastImportedAt *time.Time `json:"last_imported_at"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

// ExportCandidateQuestion is one question in a Candidate's private Practice Question Bank (Phase 5).
// It strictly omits rubric_id and expected_answer at compile time.
type ExportCandidateQuestion struct {
	ID         uuid.UUID  `json:"id"`
	SourceType string     `json:"source_type"`
	Content    string     `json:"content"`
	Tags       []string   `json:"tags"`
	LevelID    *uuid.UUID `json:"level_id"`
	Difficulty *string    `json:"difficulty"`
	IsActive   bool       `json:"is_active"`
	CreatedAt  time.Time  `json:"created_at"`
	UpdatedAt  time.Time  `json:"updated_at"`
}
