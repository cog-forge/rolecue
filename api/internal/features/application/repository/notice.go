package repository

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// NoticeContexts reads what the Application emails need for the given Applications: the Candidate, the
// Recruiter who owns the posting, the posting title and the interview deadline (KAN-219). An id that
// matches no Application is left out. An empty list returns nil without a query.
func (r *Repository) NoticeContexts(ctx context.Context, ids []uuid.UUID) ([]domain.NoticeContext, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := r.queries.ListNoticeContexts(ctx, ids)
	if err != nil {
		return nil, internal(err)
	}
	contexts := make([]domain.NoticeContext, 0, len(rows))
	for _, row := range rows {
		contexts = append(contexts, domain.NoticeContext{
			ApplicationID: row.ApplicationID, JobPostingID: row.JobPostingID, PostingTitle: row.PostingTitle,
			CandidateName: row.CandidateName, CandidateEmail: row.CandidateEmail, RecruiterEmail: row.RecruiterEmail,
			InterviewDeadline: timePtr(row.InterviewDeadline),
			Status:            domain.ApplicationStatus(row.Status),
		})
	}
	return contexts, nil
}

// PostingNoticeContexts reads the title and the owner's email of the given postings. An id that matches no
// posting is left out. An empty list returns nil without a query.
func (r *Repository) PostingNoticeContexts(ctx context.Context, ids []uuid.UUID) ([]domain.PostingNoticeContext, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := r.queries.ListPostingNoticeContexts(ctx, ids)
	if err != nil {
		return nil, internal(err)
	}
	contexts := make([]domain.PostingNoticeContext, 0, len(rows))
	for _, row := range rows {
		contexts = append(contexts, domain.PostingNoticeContext{PostingID: row.PostingID, Title: row.Title, RecruiterEmail: row.RecruiterEmail})
	}
	return contexts, nil
}

// ClaimInterviewReminders marks the Applications whose interview deadline falls within lead from now as
// reminded and returns their ids. An Application is returned once: a second call, or another instance's call,
// does not return it again.
func (r *Repository) ClaimInterviewReminders(ctx context.Context, now time.Time, lead time.Duration) ([]uuid.UUID, error) {
	ids, err := r.queries.ClaimInterviewReminders(ctx, ClaimInterviewRemindersParams{
		Now:   pgtype.Timestamptz{Time: now, Valid: true},
		Until: pgtype.Timestamptz{Time: now.Add(lead), Valid: true},
	})
	if err != nil {
		return nil, internal(err)
	}
	return ids, nil
}

// ReleaseInterviewReminders clears the reminder mark of the given Applications, so the next
// ClaimInterviewReminders returns them again. An empty list does nothing.
func (r *Repository) ReleaseInterviewReminders(ctx context.Context, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	if err := r.queries.ReleaseInterviewReminders(ctx, ids); err != nil {
		return internal(err)
	}
	return nil
}
