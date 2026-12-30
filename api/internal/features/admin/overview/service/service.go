package service

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/overview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

const adminRole = "admin"

// Repository is the persistence contract consumed by the Admin overview. Every method is read-only.
type Repository interface {
	Accounts(ctx context.Context, window, previous domain.OverviewWindow) (domain.OverviewAccounts, error)
	Postings(ctx context.Context) (domain.OverviewPostings, error)
	Applications(ctx context.Context, window, previous domain.OverviewWindow) (domain.OverviewApplications, error)
	Interviews(ctx context.Context, window, previous domain.OverviewWindow) (domain.OverviewInterviews, domain.OverviewInterviewActivity, error)
}

// Finance supplies the wallet billing summary for the window.
type Finance interface {
	Summary(ctx context.Context, from, to time.Time) (domain.OverviewFinance, error)
}

type Service struct {
	repository Repository
	finance    Finance
	now        func() time.Time
	cache      cache.Store
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

func New(repository Repository, finance Finance) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("admin overview repository is required")
	}
	if finance == nil {
		return nil, fmt.Errorf("admin overview finance is required")
	}
	return &Service{repository: repository, finance: finance, now: time.Now}, nil
}

// Get returns the Admin overview for a window of days (7, 30 or 90). Zero means the default window.
// The role is checked before anything is queried.
func (s *Service) Get(ctx context.Context, role string, days int) (domain.Overview, error) {
	if role != adminRole {
		return domain.Overview{}, apperror.New(apperror.CodeForbidden, "only administrators can view the admin overview")
	}
	windowDays, err := resolveDays(days)
	if err != nil {
		return domain.Overview{}, err
	}
	load := func(loadCtx context.Context) (domain.Overview, error) {
		// Use one microsecond-precision cutoff for PostgreSQL and the serialized window bounds.
		now := s.now().Truncate(time.Microsecond)
		duration := time.Duration(windowDays) * 24 * time.Hour
		window := domain.OverviewWindow{Days: windowDays, From: now.Add(-duration), To: now}
		previous := domain.OverviewWindow{Days: windowDays, From: window.From.Add(-duration), To: window.From}

		accounts, err := s.repository.Accounts(loadCtx, window, previous)
		if err != nil {
			return domain.Overview{}, err
		}
		postings, err := s.repository.Postings(loadCtx)
		if err != nil {
			return domain.Overview{}, err
		}
		applications, err := s.repository.Applications(loadCtx, window, previous)
		if err != nil {
			return domain.Overview{}, err
		}
		interviews, activity, err := s.repository.Interviews(loadCtx, window, previous)
		if err != nil {
			return domain.Overview{}, err
		}
		finance, err := s.finance.Summary(loadCtx, window.From, window.To)
		if err != nil {
			return domain.Overview{}, err
		}
		previousFinance, err := s.finance.Summary(loadCtx, previous.From, previous.To)
		if err != nil {
			return domain.Overview{}, err
		}
		finance.PreviousRevenueUSDCents = previousFinance.RevenueUSDCents
		return domain.Overview{
			GeneratedAt:       now,
			Window:            window,
			PreviousWindow:    previous,
			Accounts:          accounts,
			JobPostings:       postings,
			Applications:      applications,
			Interviews:        interviews,
			InterviewActivity: activity,
			Finance:           finance,
		}, nil
	}
	if s.cache == nil {
		return load(ctx)
	}
	key := fmt.Sprintf("ao:get:e%d:d%d", s.cache.Epoch(cache.NSAdminOverview()), windowDays)
	return cache.GetOrLoad(ctx, s.cache, key, 45*time.Second, load)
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
