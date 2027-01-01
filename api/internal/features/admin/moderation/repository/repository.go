package repository

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/postingpolicy"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	evaluationrepository "github.com/cog-forge/rolecue/api/internal/features/evaluation/repository"
	qbdomain "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository takes the pool, not just DBTX, because a decision runs in one transaction.
type Repository struct {
	pool          *pgxpool.Pool
	queries       *Queries
	questionLimit int
	settings      bizsettings.Source
}

// Option configures a Repository.
type Option func(*Repository)

// WithQuestionLimit sets the fallback question limit used by approval metric-coverage checks when the
// posting's bank is empty. Non-empty recruitment banks deliver all stored core questions (len(bank)).
func WithQuestionLimit(limit int) Option {
	return func(r *Repository) { r.questionLimit = evaluationdomain.ResolveQuestionLimit(limit) }
}

// WithSettingsSource makes the coverage checks use the live core question limit instead of the startup value.
func WithSettingsSource(source bizsettings.Source) Option {
	return func(r *Repository) { r.settings = source }
}

// limit is the core question limit the coverage checks use now.
func (r *Repository) limit(ctx context.Context) int {
	return bizsettings.CoreQuestions(ctx, r.settings, r.questionLimit)
}

func NewRepository(pool *pgxpool.Pool, options ...Option) *Repository {
	r := &Repository{pool: pool, queries: New(pool), questionLimit: evaluationdomain.DefaultQuestionLimit}
	for _, option := range options {
		option(r)
	}
	return r
}

func (r *Repository) List(ctx context.Context, filter domain.ListFilter) ([]domain.PostingSummary, int64, error) {
	status := statusArg(filter.Status)
	from, to := timeArg(filter.From), timeArg(filter.To)
	rows, err := r.queries.ListPostings(ctx, ListPostingsParams{
		Status: status, RecruiterID: filter.RecruiterID, CreatedFrom: from, CreatedTo: to,
		PageLimit: filter.Limit, PageOffset: filter.Offset,
	})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	total, err := r.queries.CountPostings(ctx, CountPostingsParams{
		Status: status, RecruiterID: filter.RecruiterID, CreatedFrom: from, CreatedTo: to,
	})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	out := make([]domain.PostingSummary, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.PostingSummary{
			ID:               row.ID,
			Title:            row.Title,
			Status:           domain.PostingStatus(row.Status),
			CreatedAt:        row.CreatedAt.Time,
			UpdatedAt:        row.UpdatedAt.Time,
			SubmissionCount:  row.SubmissionCount,
			LastRejectReason: row.LastRejectReason,
			IsResubmission:   isResubmission(row.Status, true, row.LastRejectReason),
			Recruiter:        domain.Recruiter{ID: row.RecruiterID, Name: row.RecruiterName, Email: row.RecruiterEmail},
		})
	}
	return out, total, nil
}

func (r *Repository) Get(ctx context.Context, id uuid.UUID) (domain.ReviewPosting, error) {
	row, err := r.queries.GetPosting(ctx, GetPostingParams{ID: id, MaxRunes: qbdomain.MaxExpectedAnswerRunes, MaxWords: qbdomain.MaxExpectedAnswerWords})
	if err != nil {
		return domain.ReviewPosting{}, persistenceError(err)
	}
	requirements, err := r.queries.ListReviewRequirements(ctx, row.JdID)
	if err != nil {
		return domain.ReviewPosting{}, persistenceError(err)
	}
	confirmed := make([]domain.Requirement, 0, len(requirements))
	for _, requirement := range requirements {
		confirmed = append(confirmed, domain.Requirement{Name: requirement.Name, Target: requirement.Target, Type: requirement.Type})
	}
	questionRows, err := r.queries.ListReviewQuestions(ctx, ListReviewQuestionsParams{
		JdID:        row.JdID,
		RecruiterID: row.RecruiterID,
		MaxRunes:    qbdomain.MaxExpectedAnswerRunes,
		MaxWords:    qbdomain.MaxExpectedAnswerWords,
	})
	if err != nil {
		return domain.ReviewPosting{}, persistenceError(err)
	}
	questions := make([]domain.ReviewQuestion, 0, len(questionRows))
	for _, q := range questionRows {
		questions = append(questions, domain.ReviewQuestion{
			ID:                q.ID,
			Content:           q.Content,
			ExpectedAnswer:    q.ExpectedAnswer,
			RubricID:          q.RubricID,
			RubricName:        q.RubricName,
			GradingIncomplete: q.GradingIncomplete != nil && *q.GradingIncomplete,
			AdminComment:      q.AdminComment,
		})
	}
	coverage, err := evaluationrepository.BankCoverage(ctx, r.pool, row.ID, row.JdID, r.limit(ctx))
	if err != nil {
		return domain.ReviewPosting{}, persistenceError(err)
	}
	aiReview, err := r.latestAIReview(ctx, row.ID, row.SubmissionCount)
	if err != nil {
		return domain.ReviewPosting{}, persistenceError(err)
	}
	return domain.ReviewPosting{
		Coverage:    &coverage,
		CompanyName: row.CompanyName, CompanyWebsite: row.CompanyWebsite,
		SeniorityLevel: row.SeniorityLevel, RefinementNote: row.RefinementNote, Requirements: confirmed,
		ID: row.ID, Title: row.Title, Status: domain.PostingStatus(row.Status),
		RejectReason: row.RejectReason, LastRejectReason: row.LastRejectReason,
		RejectRuleIDs: ruleList(row.RejectRuleIds), LastRejectRuleIDs: ruleList(row.LastRejectRuleIds),
		PolicyAcceptedVersion: row.PolicyAcceptedVersion, PolicyAcceptedAt: timePtr(row.PolicyAcceptedAt),
		SubmissionCount: row.SubmissionCount,
		IsResubmission:  isResubmission(row.Status, row.ReviewSubmitted, row.LastRejectReason),
		Recruiter:       domain.Recruiter{ID: row.RecruiterID, Name: row.RecruiterName, Email: row.RecruiterEmail},
		Location:        row.Location, EmploymentType: row.EmploymentType, SalaryMin: row.SalaryMin, SalaryMax: row.SalaryMax,
		SalaryCurrency: row.SalaryCurrency,
		InterviewSlot:  row.InterviewSlot, InterviewDuration: row.InterviewDuration, InterviewWindowHours: row.InterviewWindowHours, EarlyStopRun: row.EarlyStopRun,
		RequiredAvatar:         namedRef(row.RequiredAvatarID, row.AvatarName),
		RequiredVoice:          namedRef(row.RequiredVoiceID, row.VoiceName),
		CreatedAt:              row.CreatedAt.Time,
		ContentPath:            row.ContentPath,
		StoredText:             row.RawText,
		CoreQuestionCount:      row.CoreQuestionCount,
		Questions:              questions,
		GradingIncompleteCount: row.GradingIncompleteCount,
		ReviewSubmitted:        row.ReviewSubmitted,
		AIReview:               aiReview,
		WeightsConfigured:      row.WeightsConfigured,
	}, nil
}

// latestAIReview returns the latest AI review of one submission, or nil when none was stored. A stored result
// that can no longer be read is logged and treated as none: the Admin can run a new review, and must be able to
// open the posting either way.
func (r *Repository) latestAIReview(ctx context.Context, postingID uuid.UUID, submissionCount int32) (*domain.AIReviewSummary, error) {
	row, err := r.queries.GetLatestAIReview(ctx, GetLatestAIReviewParams{JobPostingID: postingID, SubmissionCount: submissionCount})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	review, err := decodeAIReview(row.Result)
	if err != nil {
		logger.FromContext(ctx).Warn("stored ai review could not be read", logger.Op("moderation.read_ai_review"),
			logger.String("job_posting_id", postingID.String()), logger.Cause(err))
		return nil, nil
	}
	review.CreatedAt = row.CreatedAt.Time
	return &review, nil
}

// decodeAIReview also refuses JSON that decodes but is not a review of the policy, such as a result stored in
// another shape: the page would show it as a review that found nothing.
func decodeAIReview(result []byte) (domain.AIReviewSummary, error) {
	var review domain.AIReviewSummary
	if err := json.Unmarshal(result, &review); err != nil {
		return domain.AIReviewSummary{}, err
	}
	if review.Recommendation == "" || review.PolicyChecks == nil || review.FieldComparison == nil {
		return domain.AIReviewSummary{}, errors.New("the stored result is not a policy review")
	}
	return review, nil
}

// SaveAIReview stores a review under the submission the AI read and returns when it was stored.
func (r *Repository) SaveAIReview(ctx context.Context, postingID uuid.UUID, submissionCount int32, adminID uuid.UUID, review domain.AIReviewSummary) (time.Time, error) {
	result, err := json.Marshal(review)
	if err != nil {
		return time.Time{}, persistenceError(err)
	}
	createdAt, err := r.queries.InsertAIReview(ctx, InsertAIReviewParams{
		JobPostingID: postingID, SubmissionCount: submissionCount, PolicyVersion: postingpolicy.Version(),
		Result: result, RequestedBy: optionalID(adminID),
	})
	if err != nil {
		return time.Time{}, persistenceError(err)
	}
	return createdAt.Time, nil
}

// Decide returns domain.ErrNotPending when the posting is not pending and submitted (the service then reads
// it to tell the cases apart). Approval also needs a non-empty bank (ErrQuestionBankNotReady) in which every
// question has an active permitted rubric and a valid expected answer (ErrGradingIncomplete, KAN-331).
// Rejection needs neither. The checks run after the posting row is locked, in statements of their own, so
// they see any bank change that committed before the lock was granted; every bank change also withdraws
// the submission, which the guard on the locked row then catches. The row of posting_moderation_decisions is
// written under the same lock and commits with the status, so every decision that took effect has exactly
// one row and a refused or repeated one has none.
func (r *Repository) Decide(ctx context.Context, id uuid.UUID, decision domain.Decision) error {
	// Only a rejection has a reason and rules; an approval stores neither, whatever it was given.
	recorded, reason, ruleIDs := "approved", (*string)(nil), []string{}
	if decision.Status == domain.PostingStatusRejected {
		recorded, reason, ruleIDs = "rejected", decision.Reason, ruleList(decision.RuleIDs)
	}
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		locked, err := q.LockPostingForDecision(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotPending
		}
		if err != nil {
			return err
		}
		if locked.Status != string(domain.PostingStatusPending) || !locked.ReviewSubmitted {
			return domain.ErrNotPending
		}
		if locked.SubmissionCount != decision.SubmissionCount {
			return domain.ErrPostingChanged
		}
		if decision.Status == domain.PostingStatusOpen {
			count, err := q.CountCoreQuestions(ctx, locked.JdID)
			if err != nil {
				return err
			}
			if count == 0 {
				return domain.ErrQuestionBankNotReady
			}
			if count > 100 {
				return domain.ErrQuestionBankLimitReached
			}
			incomplete, err := q.CountIncompleteGrading(ctx, CountIncompleteGradingParams{
				JdID: locked.JdID, RecruiterID: locked.RecruiterID, MaxRunes: qbdomain.MaxExpectedAnswerRunes, MaxWords: qbdomain.MaxExpectedAnswerWords})
			if err != nil {
				return err
			}
			if incomplete > 0 {
				return domain.ErrGradingIncomplete
			}
			// Metric coverage (KAN-377): an approved posting must let every Candidate start, and the bank is
			// locked from here on. Read under the posting lock, like the checks above, so a bank, weight or
			// rubric change cannot land between this check and the approval.
			coverage, err := evaluationrepository.BankCoverage(ctx, tx, id, locked.JdID, r.limit(ctx))
			if err != nil {
				return err
			}
			if !coverage.Passes {
				return domain.ErrMetricCoverageIncomplete
			}
		}
		n, err := q.DecidePosting(ctx, DecidePostingParams{ID: id, NewStatus: string(decision.Status), RejectReason: reason, RejectRuleIds: ruleIDs})
		if err != nil {
			return err
		}
		if n == 0 {
			return domain.ErrNotPending
		}
		return q.RecordDecision(ctx, RecordDecisionParams{
			ID: id, AdminID: optionalID(decision.AdminID), Decision: recorded, RuleIds: ruleIDs, Reason: reason,
			PolicyVersion: postingpolicy.Version(),
		})
	})
	if err != nil && !isDomainError(err) {
		return persistenceError(err)
	}
	return err
}

func (r *Repository) SetQuestionComment(ctx context.Context, postingID, questionID uuid.UUID, comment *string) error {
	n, err := r.queries.SetQuestionAdminComment(ctx, SetQuestionAdminCommentParams{
		PostingID:    postingID,
		QuestionID:   questionID,
		AdminComment: comment,
	})
	if err != nil {
		return persistenceError(err)
	}
	if n == 0 {
		return apperror.New(apperror.CodeJobPostingNotFound, "question not found in this pending job posting")
	}
	return nil
}

func isResubmission(status string, reviewSubmitted bool, lastRejectReason *string) bool {
	return status == string(domain.PostingStatusPending) && reviewSubmitted &&
		lastRejectReason != nil && strings.TrimSpace(*lastRejectReason) != ""
}

func isDomainError(err error) bool {
	var appErr *apperror.AppError
	return errors.As(err, &appErr)
}

func statusArg(status *domain.PostingStatus) *string {
	if status == nil {
		return nil
	}
	s := string(*status)
	return &s
}

func timeArg(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// optionalID stores the zero ID as NULL, which is what the admin columns hold once that account is deleted.
func optionalID(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

// ruleList never returns nil: the columns are NOT NULL and the API returns [] instead of null.
func ruleList(ids []string) []string {
	if ids == nil {
		return []string{}
	}
	return ids
}

func namedRef(id *uuid.UUID, name *string) *domain.NamedRef {
	if id == nil {
		return nil
	}
	return &domain.NamedRef{ID: *id, Name: name}
}

func persistenceError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.Wrap(apperror.CodeJobPostingNotFound, "job posting not found", err)
	}
	return apperror.Wrap(apperror.CodeInternal, "job posting moderation persistence failed", err)
}
