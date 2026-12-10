// Package service records AI usage, raises the monthly alert and answers the Admin's questions about cost.
package service

import (
	"context"
	"math/big"
	"regexp"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// AlertRepository is what the threshold and its alerts need.
type AlertRepository interface {
	SaveThreshold(ctx context.Context, adminID uuid.UUID, usd *string) error
	CurrentThreshold(ctx context.Context) (*string, error)
	ThresholdHistory(ctx context.Context) ([]domain.ThresholdChange, error)
	SpendBetween(ctx context.Context, from, to time.Time) (string, error)
	RaiseAlert(ctx context.Context, from, to time.Time) error
	Alerts(ctx context.Context) ([]domain.Alert, error)
}

// Alerts owns the monthly threshold. It only informs: nothing is ever blocked on cost.
type Alerts struct {
	repo AlertRepository
	now  func() time.Time
}

func NewAlerts(repo AlertRepository) *Alerts { return &Alerts{repo: repo, now: time.Now} }

// WithClock replaces the clock, for tests.
func (a *Alerts) WithClock(now func() time.Time) *Alerts {
	a.now = now
	return a
}

func (a *Alerts) month() (time.Time, time.Time) {
	y, m, _ := a.now().UTC().Date()
	from := time.Date(y, m, 1, 0, 0, 0, 0, time.UTC)
	return from, from.AddDate(0, 1, 0)
}

// Check raises the current month's alert when it is due. It is safe to run any number of times.
func (a *Alerts) Check(ctx context.Context) error {
	from, to := a.month()
	return a.repo.RaiseAlert(ctx, from, to)
}

var thresholdPattern = regexp.MustCompile(`^\d{1,16}(\.\d{1,2})?$`)

// SetThreshold saves a positive USD amount with at most two decimals, or nil to turn alerts off, and alerts at
// once when the month already reached it.
func (a *Alerts) SetThreshold(ctx context.Context, adminID uuid.UUID, usd *string) (domain.Threshold, error) {
	if usd != nil {
		amount, ok := new(big.Rat).SetString(*usd)
		if !thresholdPattern.MatchString(*usd) || !ok || amount.Sign() <= 0 {
			return domain.Threshold{}, apperror.New(apperror.CodeValidation, "the threshold must be a positive USD amount with at most two decimals")
		}
	}
	if err := a.repo.SaveThreshold(ctx, adminID, usd); err != nil {
		return domain.Threshold{}, err
	}
	logger.FromContext(ctx).Info("ai cost threshold saved", logger.Op("aicost.threshold"), logger.String("admin_id", adminID.String()))
	if err := a.Check(ctx); err != nil {
		return domain.Threshold{}, err
	}
	return a.Threshold(ctx)
}

// Threshold returns the amount in force, this month's recorded spend and the history of saves.
func (a *Alerts) Threshold(ctx context.Context) (domain.Threshold, error) {
	usd, err := a.repo.CurrentThreshold(ctx)
	if err != nil {
		return domain.Threshold{}, err
	}
	from, to := a.month()
	total, err := a.repo.SpendBetween(ctx, from, to)
	if err != nil {
		return domain.Threshold{}, err
	}
	history, err := a.repo.ThresholdHistory(ctx)
	if err != nil {
		return domain.Threshold{}, err
	}
	state := domain.Threshold{USD: usd, MonthTotalUSD: total, History: history}
	if usd != nil {
		state.Reached = atLeast(total, *usd)
	}
	return state, nil
}

// List returns the alerts, newest month first.
func (a *Alerts) List(ctx context.Context) ([]domain.Alert, error) { return a.repo.Alerts(ctx) }

// atLeast compares two decimal amounts exactly.
func atLeast(a, b string) bool {
	x, okx := new(big.Rat).SetString(a)
	y, oky := new(big.Rat).SetString(b)
	return okx && oky && x.Cmp(y) >= 0
}
