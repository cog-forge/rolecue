package service

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

const recruiterRole = "recruiter"

// Repository is the persistence contract consumed by the Recruiter overview. Every method is read-only
// and scoped to the caller's own Job Postings.
type Repository interface {
	Applications(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) (domain.RecruiterOverviewApplications, error)
	Interviews(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) (domain.RecruiterOverviewInterviews, error)
	Postings(ctx context.Context, recruiterID uuid.UUID) (domain.RecruiterOverviewPostings, error)
	Activity(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) (domain.RecruiterOverviewActivity, error)
	TopPostings(ctx context.Context, recruiterID uuid.UUID, window, previous domain.RecruiterOverviewWindow) ([]domain.RecruiterTopPosting, error)
}

type Service struct {
	repository Repository
	now        func() time.Time
}

func New(repository Repository) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("recruiter overview repository is required")
	}
	return &Service{repository: repository, now: time.Now}, nil
}

// Get returns the overview of one Recruiter for a window of days (7, 30 or 90). Zero means the default
// window. The role is checked before anything is queried.
func (s *Service) Get(ctx context.Context, recruiterID uuid.UUID, role string, days int) (domain.RecruiterOverview, error) {
	if role != recruiterRole {
		return domain.RecruiterOverview{}, apperror.New(apperror.CodeForbidden, "only recruiters can view the recruiter overview")
	}
	windowDays, err := resolveDays(days)
	if err != nil {
		return domain.RecruiterOverview{}, err
	}
	// One microsecond-precision cutoff for PostgreSQL and the serialized window bounds.
	now := s.now().Truncate(time.Microsecond)
	duration := time.Duration(windowDays) * 24 * time.Hour
	window := domain.RecruiterOverviewWindow{Days: windowDays, From: now.Add(-duration), To: now}
	previous := domain.RecruiterOverviewWindow{Days: windowDays, From: window.From.Add(-duration), To: window.From}

	applications, err := s.repository.Applications(ctx, recruiterID, window, previous)
	if err != nil {
		return domain.RecruiterOverview{}, err
	}
	interviews, err := s.repository.Interviews(ctx, recruiterID, window, previous)
	if err != nil {
		return domain.RecruiterOverview{}, err
	}
	postings, err := s.repository.Postings(ctx, recruiterID)
	if err != nil {
		return domain.RecruiterOverview{}, err
	}
	activity, err := s.repository.Activity(ctx, recruiterID, window, previous)
	if err != nil {
		return domain.RecruiterOverview{}, err
	}
	top, err := s.repository.TopPostings(ctx, recruiterID, window, previous)
	if err != nil {
		return domain.RecruiterOverview{}, err
	}
	if top == nil {
		top = []domain.RecruiterTopPosting{}
	}
	return domain.RecruiterOverview{
		GeneratedAt: now, Window: window, PreviousWindow: previous,
		Applications: applications, Interviews: interviews, Postings: postings, Activity: activity, TopPostings: top,
	}, nil
}

func resolveDays(days int) (int, error) {
	if days == 0 {
		return domain.DefaultWindowDays, nil
	}
	if slices.Contains(domain.WindowDays, days) {
		return days, nil
	}
	return 0, apperror.New(apperror.CodeValidation, "days must be 7, 30 or 90")
}
