package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/account/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/dbnum"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func readFailed(err error) error {
	return apperror.Wrap(apperror.CodeInternal, "could not read the account data", err)
}

// ExportProfile reads the account's own profile row.
func (r *Repository) ExportProfile(ctx context.Context, id uuid.UUID) (domain.ExportProfile, error) {
	row, err := r.queries.ExportProfile(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ExportProfile{}, apperror.New(apperror.CodeAccountNotFound, "account not found")
	}
	if err != nil {
		return domain.ExportProfile{}, readFailed(err)
	}
	return domain.ExportProfile{
		ID: row.ID, Email: row.Email, FullName: row.Name, Role: row.Role, Image: row.Image,
		CompanyName: row.CompanyName, CompanyWebsite: row.CompanyWebsite, CreatedAt: row.CreatedAt.Time,
	}, nil
}

// ExportRoleProfiles lists the account's own Role Profiles, oldest first.
func (r *Repository) ExportRoleProfiles(ctx context.Context, id uuid.UUID) ([]domain.ExportRoleProfile, error) {
	rows, err := r.queries.ExportRoleProfiles(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportRoleProfile
	for _, row := range rows {
		out = append(out, domain.ExportRoleProfile{ID: row.ID, Title: row.Title, Status: row.Status, CreatedAt: row.CreatedAt.Time})
	}
	if err := r.attachRoadmaps(ctx, id, out); err != nil {
		return nil, err
	}
	if err := r.attachCandidateGoals(ctx, id, out); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *Repository) attachCandidateGoals(ctx context.Context, owner uuid.UUID, profiles []domain.ExportRoleProfile) error {
	if len(profiles) == 0 {
		return nil
	}
	rows, err := r.queries.ExportCandidateGoals(ctx, owner)
	if err != nil {
		return readFailed(err)
	}
	byProfile := make(map[uuid.UUID]*domain.ExportCandidateGoal, len(rows))
	for _, row := range rows {
		var targetDate *string
		if row.TargetDate.Valid {
			formatted := row.TargetDate.Time.Format("2006-01-02")
			targetDate = &formatted
		}
		targetScore := 80.0
		if f := dbnum.Float(row.TargetScore); f != nil {
			targetScore = *f
		}
		priority := row.PriorityItemIds
		if priority == nil {
			priority = []uuid.UUID{}
		}
		byProfile[row.RoleProfileID] = &domain.ExportCandidateGoal{
			WeeklySessionsTarget: row.WeeklySessionsTarget,
			TargetScore:          targetScore,
			TargetDate:           targetDate,
			PriorityItemIDs:      priority,
			CreatedAt:            row.CreatedAt.Time,
			UpdatedAt:            row.UpdatedAt.Time,
		}
	}
	for i := range profiles {
		profiles[i].Goal = byProfile[profiles[i].ID]
	}
	return nil
}

// attachRoadmaps adds each Role Profile's Learning Roadmap: status, topics in display order and the practice
// answers linked to them (KAN-356). Everything is read for the owner only; a profile without a Roadmap row keeps a
// nil Roadmap.
func (r *Repository) attachRoadmaps(ctx context.Context, owner uuid.UUID, profiles []domain.ExportRoleProfile) error {
	if len(profiles) == 0 {
		return nil
	}
	roadmaps, err := r.queries.ExportRoadmaps(ctx, owner)
	if err != nil {
		return readFailed(err)
	}
	items, err := r.queries.ExportRoadmapItems(ctx, owner)
	if err != nil {
		return readFailed(err)
	}
	results, err := r.queries.ExportRoadmapResults(ctx, owner)
	if err != nil {
		return readFailed(err)
	}
	byRoadmap := make(map[uuid.UUID]*domain.ExportRoadmap, len(roadmaps))
	byProfile := make(map[uuid.UUID]*domain.ExportRoadmap, len(roadmaps))
	for _, row := range roadmaps {
		rm := &domain.ExportRoadmap{GenerationStatus: row.GenerationStatus, Topics: []domain.ExportRoadmapTopic{}, Results: []domain.ExportRoadmapResult{}}
		byRoadmap[row.ID] = rm
		byProfile[row.RoleProfileID] = rm
	}
	for _, row := range items {
		if rm := byRoadmap[row.RoadmapID]; rm != nil {
			rm.Topics = append(rm.Topics, domain.ExportRoadmapTopic{ID: row.ID, Title: row.Title, Description: row.Description, Position: row.Position})
		}
	}
	for _, row := range results {
		if rm := byRoadmap[row.RoadmapID]; rm != nil {
			rm.Results = append(rm.Results, domain.ExportRoadmapResult{
				TopicID: row.TopicID, InterviewID: row.InterviewID, QuestionNumber: row.QuestionPosition,
				Score: dbnum.Float(row.Score), LinkedAt: row.CreatedAt.Time,
			})
		}
	}
	for i := range profiles {
		profiles[i].Roadmap = byProfile[profiles[i].ID]
	}
	return nil
}

// ExportInterviewSetups lists the Candidate's own saved interview setups, oldest first.
func (r *Repository) ExportInterviewSetups(ctx context.Context, id uuid.UUID) ([]domain.ExportInterviewSetup, error) {
	rows, err := r.queries.ExportInterviewSetups(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportInterviewSetup
	for _, row := range rows {
		out = append(out, domain.ExportInterviewSetup{
			ID: row.ID, Type: row.Type, RoleProfileID: row.RoleProfileID, ApplicationID: row.ApplicationID,
			AvatarID: row.AvatarID, VoiceID: row.VoiceID, Environment: row.Environment,
			CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
		})
	}
	return out, nil
}

// ExportApplications lists the Candidate's own Applications, oldest first.
func (r *Repository) ExportApplications(ctx context.Context, id uuid.UUID) ([]domain.ExportApplication, error) {
	rows, err := r.queries.ExportApplications(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportApplication
	for _, row := range rows {
		out = append(out, domain.ExportApplication{
			ID: row.ID, JobPostingTitle: row.Title, Status: row.Status, RejectReason: row.RejectReason,
			InterviewDeadline: timePtr(row.InterviewDeadline), CreatedAt: row.CreatedAt.Time,
			UpdatedAt: row.UpdatedAt.Time, CVKey: row.CvPath,
		})
	}
	return out, nil
}

// ExportInterviews lists the Candidate's own interviews with turns and, for practice interviews,
// scores. A recruitment interview carries the questions only: its answers, scores and recording are shown
// to the posting's Recruiter alone, as the privacy page says. A recording key is set only for a recording
// whose upload finished (record_status ready).
func (r *Repository) ExportInterviews(ctx context.Context, id uuid.UUID) ([]domain.ExportInterview, error) {
	rows, err := r.queries.ExportInterviews(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportInterview
	for _, row := range rows {
		out = append(out, domain.ExportInterview{
			ID: row.ID, Type: row.Type, ApplicationID: row.ApplicationID, StartedAt: row.StartedAt.Time,
			CompletedAt: timePtr(row.CompletedAt), EndReason: row.EndReason, Score: dbnum.Float(row.Score),
			ScoreOutcome: row.ScoreOutcome, Feedback: row.Feedback, RecordKey: recordKey(row.RecordKey),
			Turns: []domain.ExportTurn{},
		})
	}
	for n := range out {
		item := &out[n]
		if item.Type != "practice" {
			// The report view hides score, feedback and breakdown from a recruitment Candidate.
			item.Score, item.ScoreOutcome, item.Feedback, item.RecordKey = nil, nil, nil, nil
		}
		if err := r.loadTurns(ctx, item); err != nil {
			return nil, err
		}
		if item.Type == "practice" {
			if err := r.loadScores(ctx, item); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

// recordKey reads the CASE expression of ExportInterviews, which sqlc types as interface{}: the key of a
// ready recording, or NULL.
func recordKey(value interface{}) *string {
	key, ok := value.(string)
	if !ok {
		return nil
	}
	return &key
}

func (r *Repository) loadTurns(ctx context.Context, item *domain.ExportInterview) error {
	rows, err := r.queries.ExportTurns(ctx, item.ID)
	if err != nil {
		return readFailed(err)
	}
	for _, row := range rows {
		t := domain.ExportTurn{
			Position: row.Position, Kind: row.Kind, Question: row.Question, Answer: row.Answer, Heard: row.Heard,
			Feedback: row.Feedback, AskedAt: timePtr(row.AskedAt), AnsweredAt: timePtr(row.AnsweredAt),
		}
		if item.Type != "practice" {
			t.Feedback, t.Answer, t.Heard = nil, nil, nil
		} else if row.TelemetryInputMode != nil {
			t.Telemetry = &domain.ExportTurnTelemetry{
				InputMode:          *row.TelemetryInputMode,
				SpeakingDurationMs: row.TelemetrySpeakingDurationMs,
				ClientThinkingMs:   row.TelemetryClientThinkingMs,
				RetakeCount:        int32Val(row.TelemetryRetakeCount),
				ReplaceCount:       int32Val(row.TelemetryReplaceCount),
				AppendCount:        int32Val(row.TelemetryAppendCount),
				RepeatCount:        int32Val(row.TelemetryRepeatCount),
				NudgeCount:         int32Val(row.TelemetryNudgeCount),
				LowConfidence:      boolVal(row.TelemetryLowConfidence),
				WasHeld:            boolVal(row.TelemetryWasHeld),
				HadReconnect:       boolVal(row.TelemetryHadReconnect),
				WordCount:          int32Val(row.TelemetryWordCount),
			}
		}
		item.Turns = append(item.Turns, t)
	}
	return nil
}

func (r *Repository) loadScores(ctx context.Context, item *domain.ExportInterview) error {
	rows, err := r.queries.ExportScores(ctx, item.ID)
	if err != nil {
		return readFailed(err)
	}
	for _, row := range rows {
		item.Scores = append(item.Scores, domain.ExportScore{Metric: row.Metric, Score: dbnum.Float(row.Score), Weight: row.Weight, Evidence: row.Evidence})
	}
	return r.loadCriteria(ctx, item)
}

// loadCriteria adds the graded rubric criteria of a practice interview. The rubric of a practice question is
// a system template, so its criterion names are not anyone's private text; expected answers and scoring
// guides are never exported.
func (r *Repository) loadCriteria(ctx context.Context, item *domain.ExportInterview) error {
	rows, err := r.queries.ExportCriteria(ctx, item.ID)
	if err != nil {
		return readFailed(err)
	}
	for _, row := range rows {
		item.Criteria = append(item.Criteria, domain.ExportCriterion{
			QuestionPosition: row.QuestionPosition, Criterion: row.Criterion, Metric: row.Metric,
			Points: row.Points, MaxPoints: row.MaxPoints, Evidence: row.Evidence, Feedback: row.Feedback,
		})
	}
	return nil
}

// ExportPostings lists a Recruiter's own Job Postings, oldest first.
func (r *Repository) ExportPostings(ctx context.Context, id uuid.UUID) ([]domain.ExportPosting, error) {
	rows, err := r.queries.ExportPostings(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportPosting
	for _, row := range rows {
		out = append(out, domain.ExportPosting{
			ID: row.ID, Title: row.Title, Status: row.Status, Location: row.Location,
			EmploymentType: row.EmploymentType, SalaryMin: row.SalaryMin, SalaryMax: row.SalaryMax, SalaryCurrency: row.SalaryCurrency,
			CreatedAt: row.CreatedAt.Time, PublishedAt: timePtr(row.PublishedAt),
		})
	}
	if err := r.attachRecruiterGoals(ctx, id, out); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *Repository) attachRecruiterGoals(ctx context.Context, owner uuid.UUID, postings []domain.ExportPosting) error {
	if len(postings) == 0 {
		return nil
	}
	rows, err := r.queries.ExportRecruiterGoals(ctx, owner)
	if err != nil {
		return readFailed(err)
	}
	byPosting := make(map[uuid.UUID]*domain.ExportRecruiterGoal, len(rows))
	for _, row := range rows {
		minScore := 75.0
		if f := dbnum.Float(row.MinScoreThreshold); f != nil {
			minScore = *f
		}
		byPosting[row.JobPostingID] = &domain.ExportRecruiterGoal{
			TargetHires:        row.TargetHires,
			TargetDeadline:     row.TargetDeadline.Time.Format("2006-01-02"),
			MinScoreThreshold:  minScore,
			TargetApplications: row.TargetApplications,
			TargetInterviewed:  row.TargetInterviewed,
			TargetQualified:    row.TargetQualified,
			CreatedAt:          row.CreatedAt.Time,
			UpdatedAt:          row.UpdatedAt.Time,
		}
	}
	for i := range postings {
		postings[i].Goal = byPosting[postings[i].ID]
	}
	return nil
}

func int32Val(p *int32) int32 {
	if p == nil {
		return 0
	}
	return *p
}

func boolVal(p *bool) bool {
	if p == nil {
		return false
	}
	return *p
}

// ExportRecruiterQuestionBank lists a Recruiter's private reusable Question Bank items, oldest first.
func (r *Repository) ExportRecruiterQuestionBank(ctx context.Context, id uuid.UUID) ([]domain.ExportRecruiterQuestion, error) {
	rows, err := r.queries.ExportReusableQuestions(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportRecruiterQuestion
	for _, row := range rows {
		tags := row.Tags
		if tags == nil {
			tags = []string{}
		}
		out = append(out, domain.ExportRecruiterQuestion{
			ID: row.ID, SourceType: row.SourceType, Content: row.Content, Tags: tags,
			LevelID: row.LevelID, Difficulty: row.Difficulty, RubricID: row.RubricID,
			ExpectedAnswer: row.ExpectedAnswer, IsActive: row.IsActive, ImportCount: row.ImportCount,
			LastImportedAt: timePtr(row.LastImportedAt), CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
		})
	}
	return out, nil
}

// ExportCandidateQuestionBank lists a Candidate's private practice questions without rubric_id or expected_answer.
func (r *Repository) ExportCandidateQuestionBank(ctx context.Context, id uuid.UUID) ([]domain.ExportCandidateQuestion, error) {
	rows, err := r.queries.ExportReusableQuestions(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	var out []domain.ExportCandidateQuestion
	for _, row := range rows {
		tags := row.Tags
		if tags == nil {
			tags = []string{}
		}
		out = append(out, domain.ExportCandidateQuestion{
			ID: row.ID, SourceType: row.SourceType, Content: row.Content, Tags: tags,
			LevelID: row.LevelID, Difficulty: row.Difficulty, IsActive: row.IsActive,
			CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
		})
	}
	return out, nil
}

// ExportWallet reads the coin balance and every payment or coin movement of the account, oldest first.
func (r *Repository) ExportWallet(ctx context.Context, id uuid.UUID) (domain.ExportWallet, error) {
	balance, err := r.queries.ExportWalletBalance(ctx, id)
	if err != nil {
		return domain.ExportWallet{}, readFailed(err)
	}
	rows, err := r.queries.ExportTransactions(ctx, id)
	if err != nil {
		return domain.ExportWallet{}, readFailed(err)
	}
	out := domain.ExportWallet{BalanceCoins: balance, Transactions: make([]domain.ExportTransaction, 0, len(rows))}
	for _, row := range rows {
		out.Transactions = append(out.Transactions, domain.ExportTransaction{
			ID: row.ID, Direction: row.Direction, Coins: row.Amount, Status: row.Status,
			Description: row.Description, OrderCode: row.PayosOrderCode, PriceUSDCents: row.PriceUsdCents, CreatedAt: row.CreatedAt.Time,
		})
	}
	return out, nil
}

// ExportAvatars lists the avatars in the account's inventory, oldest first.
func (r *Repository) ExportAvatars(ctx context.Context, id uuid.UUID) ([]domain.ExportAvatar, error) {
	rows, err := r.queries.ExportAvatars(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	out := make([]domain.ExportAvatar, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.ExportAvatar{
			ID: row.ID, Name: row.Name, Personality: row.Personality, Purchased: row.Purchased, CreatedAt: row.CreatedAt.Time,
		})
	}
	return out, nil
}

// ExportListings lists the Marketplace listings the account wrote, oldest first.
func (r *Repository) ExportListings(ctx context.Context, id uuid.UUID) ([]domain.ExportListing, error) {
	rows, err := r.queries.ExportListings(ctx, id)
	if err != nil {
		return nil, readFailed(err)
	}
	out := make([]domain.ExportListing, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.ExportListing{
			ID: row.ID, Title: row.Title, Description: row.Description, DefaultPersonality: row.DefaultPersonality,
			PriceCoins: row.PriceCoins, Status: row.Status, RightsNote: row.RightsNote, ReviewNote: row.ReviewNote,
			CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
		})
	}
	return out, nil
}
