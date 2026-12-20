package repository

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository reads the Recruiter overview counts. It only reads.
type Repository struct {
	queries *Queries
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{queries: New(pool)}
}

// NewRepositoryTx reads through one transaction, so a test sees its own uncommitted rows.
func NewRepositoryTx(tx pgx.Tx) *Repository {
	return &Repository{queries: New(tx)}
}

// Applications counts the caller's Applications by status, all-time, and the ones received in each window.
func (r *Repository) Applications(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) (domain.RecruiterOverviewApplications, error) {
	row, err := r.queries.CountRecruiterOverviewApplications(ctx, CountRecruiterOverviewApplicationsParams{
		RecruiterID: recruiterID, WindowFrom: timestamp(window.From), WindowTo: timestamp(window.To), PreviousFrom: timestamp(previous.From),
	})
	if err != nil {
		return domain.RecruiterOverviewApplications{}, persistenceError(err)
	}
	return domain.RecruiterOverviewApplications{
		Pending: row.Pending, InterviewEligible: row.InterviewEligible, Interviewed: row.Interviewed,
		Approved: row.Approved, Rejected: row.Rejected,
		ReceivedInWindow: row.ReceivedInWindow, ReceivedInPreviousWindow: row.ReceivedInPreviousWindow,
	}, nil
}

// Interviews counts the caller's recruitment interviews completed in each window and their average score.
func (r *Repository) Interviews(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) (domain.RecruiterOverviewInterviews, error) {
	row, err := r.queries.CountRecruiterOverviewInterviews(ctx, CountRecruiterOverviewInterviewsParams{
		RecruiterID: recruiterID, WindowFrom: timestamp(window.From), WindowTo: timestamp(window.To), PreviousFrom: timestamp(previous.From),
	})
	if err != nil {
		return domain.RecruiterOverviewInterviews{}, persistenceError(err)
	}
	return domain.RecruiterOverviewInterviews{
		CompletedInWindow: row.CompletedInWindow, CompletedInPreviousWindow: row.CompletedInPreviousWindow,
		AverageScore:         average(row.ScoredInWindow, row.AverageScore),
		PreviousAverageScore: average(row.ScoredInPreviousWindow, row.PreviousAverageScore),
	}, nil
}

// Postings counts the caller's Job Postings.
func (r *Repository) Postings(ctx context.Context, recruiterID uuid.UUID) (domain.RecruiterOverviewPostings, error) {
	row, err := r.queries.CountRecruiterOverviewPostings(ctx, recruiterID)
	if err != nil {
		return domain.RecruiterOverviewPostings{}, persistenceError(err)
	}
	return domain.RecruiterOverviewPostings{Total: row.Total, Open: row.Open, IntakeClosed: row.IntakeClosed}, nil
}

// Activity pairs applications received and interviews completed at the same offset of each window.
func (r *Repository) Activity(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) (domain.RecruiterOverviewActivity, error) {
	bucketDays := 1
	// Up to a month reads day by day; longer ranges read week by week.
	if window.Days > 31 {
		bucketDays = 7
	}
	bucketSpan := time.Duration(bucketDays) * 24 * time.Hour
	rows, err := r.queries.CountRecruiterOverviewActivity(ctx, CountRecruiterOverviewActivityParams{
		BucketSeconds: int32(bucketDays * 24 * 60 * 60), RecruiterID: recruiterID,
		WindowFrom: timestamp(window.From), WindowTo: timestamp(window.To), PreviousFrom: timestamp(previous.From),
	})
	if err != nil {
		return domain.RecruiterOverviewActivity{}, persistenceError(err)
	}
	activity := domain.RecruiterOverviewActivity{
		BucketDays: bucketDays,
		Buckets:    make([]domain.RecruiterActivityBucket, int((window.To.Sub(window.From)+bucketSpan-1)/bucketSpan)),
	}
	for _, row := range rows {
		if int(row.BucketIndex) < 0 || int(row.BucketIndex) >= len(activity.Buckets) {
			continue
		}
		activity.Buckets[row.BucketIndex] = domain.RecruiterActivityBucket{
			Applications: row.Applications, Interviews: row.Interviews,
			PreviousApplications: row.PreviousApplications, PreviousInterviews: row.PreviousInterviews,
		}
	}
	return activity, nil
}

// TopPostings ranks the caller's Job Postings by applications received in the window.
func (r *Repository) TopPostings(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) ([]domain.RecruiterTopPosting, error) {
	rows, err := r.queries.ListRecruiterTopPostings(ctx, ListRecruiterTopPostingsParams{
		RecruiterID: recruiterID, WindowFrom: timestamp(window.From), WindowTo: timestamp(window.To),
		PreviousFrom: timestamp(previous.From), RowLimit: domain.TopPostingLimit,
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.RecruiterTopPosting, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.RecruiterTopPosting{ID: row.ID, Title: row.Title, Applications: row.Applications, PreviousApplications: row.PreviousApplications})
	}
	return out, nil
}

// average is nil when nothing in the window had a score.
func average(scored int64, value float64) *float64 {
	if scored == 0 {
		return nil
	}
	return &value
}

func timestamp(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}

func persistenceError(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	return apperror.Wrap(apperror.CodeInternal, "recruiter overview persistence failed", err)
}
