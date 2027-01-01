package repository

import (
	"cmp"
	"context"
	"errors"
	"fmt"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	interviewdomain "github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	uniqueViolation        = "23505"
	applicationUniqueIndex = "applications_posting_candidate_key"
)

// CheckIntakeFunded refuses an Application to an approved posting whose Recruiter has not funded
// interview slots yet, before the CV is stored. It reads without a lock and only ever says no for a
// visible open posting without interview_slot; every other state, a missing posting included, passes
// so that InsertCandidateApplication, which re-checks under the lock, stays the one that decides.
// Funding is one-way, so a posting this call lets through never becomes unfunded.
func (r *Repository) CheckIntakeFunded(ctx context.Context, postingID uuid.UUID) error {
	state, err := r.queries.GetApplyPostingState(ctx, postingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return internal(err)
	}
	if !state.RecruiterLocked && state.Status == "open" && !state.Funded {
		return domain.ErrIntakeNotOpen
	}
	return nil
}

// InsertCandidateApplication stores a pending Application for the Candidate on an open posting.
// Under the advisory lock for the (posting, Candidate) pair and the posting's key-share lock it
// checks that the posting is visible, open and funded, and that the Candidate has no Application there yet
// (KTD6). cvKey is the storage key of the uploaded CV. The caller deletes that object when this
// returns an error.
func (r *Repository) InsertCandidateApplication(ctx context.Context, candidateID, postingID uuid.UUID, cvKey string) (domain.Submission, error) {
	var submission domain.Submission
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.LockApplyKey(ctx, applyLockKey(postingID, candidateID)); err != nil {
			return internal(err)
		}
		posting, err := q.LockApplyPosting(ctx, postingID)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrJobPostingNotFound
		}
		if err != nil {
			return internal(err)
		}
		if err := applyVisible(posting.Status, posting.Funded, posting.RecruiterLocked); err != nil {
			return err
		}
		applied, err := q.CandidateHasApplication(ctx, CandidateHasApplicationParams{JobPostingID: postingID, CandidateID: candidateID})
		if err != nil {
			return internal(err)
		}
		if applied {
			return domain.ErrAlreadyApplied
		}
		row, err := q.InsertCandidateApplication(ctx, InsertCandidateApplicationParams{
			JobPostingID: postingID, CandidateID: candidateID, CvPath: &cvKey,
		})
		if err != nil {
			// The unique index is the backstop behind the lock and the check above.
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == uniqueViolation && pgErr.ConstraintName == applicationUniqueIndex {
				return domain.ErrAlreadyApplied
			}
			return internal(err)
		}
		submission = domain.Submission{
			ID: row.ID, JobPostingID: row.JobPostingID, Status: domain.ApplicationStatus(row.Status), CreatedAt: row.CreatedAt.Time,
		}
		return nil
	})
	if err != nil {
		return domain.Submission{}, internal(err)
	}
	return submission, nil
}

// applyVisible mirrors the job board: only an open, funded posting whose Recruiter is not locked
// accepts an Application. An approved posting still waiting for interview slots, and a closed intake,
// are reported as not accepting; anything else is not found.
func applyVisible(status string, funded, recruiterLocked bool) error {
	if recruiterLocked {
		return domain.ErrJobPostingNotFound
	}
	switch status {
	case "open":
		if !funded {
			return domain.ErrIntakeNotOpen
		}
		return nil
	case "intake_closed", "closed":
		return domain.ErrIntakeNotOpen
	default:
		return domain.ErrJobPostingNotFound
	}
}

func applyLockKey(postingID, candidateID uuid.UUID) string {
	return fmt.Sprintf("candidate-apply:%s:%s", postingID, candidateID)
}

// ListCandidateApplications returns one page of the Candidate's Applications, interview-ready first, and
// the total count.
func (r *Repository) ListCandidateApplications(ctx context.Context, candidateID uuid.UUID, filter domain.CandidateListFilter, offset int32) ([]domain.CandidateApplication, int64, error) {
	statuses := make([]string, 0, len(filter.Statuses))
	for _, status := range filter.Statuses {
		statuses = append(statuses, string(status))
	}
	rows, err := r.queries.ListCandidateApplications(ctx, ListCandidateApplicationsParams{
		CandidateID: candidateID, Statuses: statuses, Sort: cmp.Or(filter.Sort, domain.CandidateSortRecent),
		PageLimit: filter.PageSize, PageOffset: offset,
	})
	if err != nil {
		return nil, 0, internal(err)
	}
	total, err := r.queries.CountCandidateApplications(ctx, CountCandidateApplicationsParams{CandidateID: candidateID, Statuses: statuses})
	if err != nil {
		return nil, 0, internal(err)
	}
	items := make([]domain.CandidateApplication, 0, len(rows))
	for _, row := range rows {
		items = append(items, domain.CandidateApplication{
			ID: row.ID, JobPostingID: row.JobPostingID, JobPostingTitle: row.JobPostingTitle,
			CompanyName: row.CompanyName, JobPostingLocation: row.JobPostingLocation,
			Status: domain.ApplicationStatus(row.Status), RejectReason: row.RejectReason,
			PostingUnavailable: row.PostingUnavailable, ReadAt: row.ReadAt.Time, InterviewHasResult: row.InterviewHasResult,
			InterviewDeadline: timePtr(row.InterviewDeadline), CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
			Interview: candidateInterview(row.InterviewID, row.InterviewCompletedAt, row.InterviewEvaluationStatus, row.InterviewEndReason),
		})
	}
	return items, total, nil
}

// CandidatePosting reads what the posting of one of the Candidate's Applications published.
func (r *Repository) CandidatePosting(ctx context.Context, candidateID, applicationID uuid.UUID) (domain.CandidatePosting, error) {
	row, err := r.queries.GetCandidatePosting(ctx, GetCandidatePostingParams{ID: applicationID, CandidateID: candidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.CandidatePosting{}, domain.ErrApplicationNotFound
	}
	if err != nil {
		return domain.CandidatePosting{}, internal(err)
	}
	requirements, err := r.queries.ListCandidatePostingRequirements(ctx, row.JdID)
	if err != nil {
		return domain.CandidatePosting{}, internal(err)
	}
	posting := domain.CandidatePosting{
		InterviewDuration:    row.InterviewDuration,
		QuestionCount:        row.QuestionCount,
		InterviewWindowHours: row.InterviewWindowHours,
		Requirements:         make([]domain.CandidateRequirement, 0, len(requirements)),
	}
	if posting.QuestionCount, err = r.interviewQuestionCount(ctx, row.JdID, row.JobPostingID, row.QuestionCount, row.TargetQuestionCount); err != nil {
		return domain.CandidatePosting{}, internal(err)
	}
	if row.RawText != nil {
		posting.RawText = *row.RawText
	} else if row.ContentPath != nil {
		posting.ContentPath = *row.ContentPath
	}
	for _, requirement := range requirements {
		posting.Requirements = append(posting.Requirements, domain.CandidateRequirement{
			Name: requirement.Name, Target: requirement.Target, Type: requirement.Type,
		})
	}
	return posting, nil
}

// GetCandidateApplication reads one of the Candidate's own Applications. Another Candidate's
// Application is application not found.
func (r *Repository) GetCandidateApplication(ctx context.Context, candidateID, applicationID uuid.UUID) (domain.CandidateApplication, error) {
	row, err := r.queries.GetCandidateApplication(ctx, GetCandidateApplicationParams{ID: applicationID, CandidateID: candidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.CandidateApplication{}, domain.ErrApplicationNotFound
	}
	if err != nil {
		return domain.CandidateApplication{}, internal(err)
	}
	return domain.CandidateApplication{
		ID: row.ID, JobPostingID: row.JobPostingID, JobPostingTitle: row.JobPostingTitle,
		CompanyName: row.CompanyName, JobPostingLocation: row.JobPostingLocation,
		Status: domain.ApplicationStatus(row.Status), RejectReason: row.RejectReason,
		PostingUnavailable: row.PostingUnavailable, ReadAt: row.ReadAt.Time, InterviewHasResult: row.InterviewHasResult,
		InterviewDeadline: timePtr(row.InterviewDeadline), CreatedAt: row.CreatedAt.Time,
		Interview: candidateInterview(row.InterviewID, row.InterviewCompletedAt, row.InterviewEvaluationStatus, row.InterviewEndReason),
		CVPath:    row.CvPath,
	}, nil
}

// interviewQuestionCount is how many questions the interview will ask. A target below the bank can be raised
// to cover every scored metric, so the same selection as the interview's is run.
func (r *Repository) interviewQuestionCount(ctx context.Context, jdID, postingID uuid.UUID, count int32, target *int32) (int32, error) {
	if target == nil || *target <= 0 {
		return count, nil
	}
	rows, err := r.queries.ListPostingBankMetrics(ctx, jdID)
	if err != nil || int(*target) >= len(rows) {
		return count, err
	}
	active, err := r.queries.ListPostingScoredMetrics(ctx, postingID)
	if err != nil {
		return 0, err
	}
	bank := make([]interviewdomain.SamplingQuestion, 0, len(rows))
	for _, row := range rows {
		bank = append(bank, interviewdomain.SamplingQuestion{ID: row.ID, Metrics: row.MetricIds})
	}
	ids, err := interviewdomain.FixedQuestions(bank, active, int(*target))
	if err != nil {
		// A bank that cannot cover the metrics cannot be started; the count stays as it is.
		return count, nil
	}
	return int32(len(ids)), nil
}
