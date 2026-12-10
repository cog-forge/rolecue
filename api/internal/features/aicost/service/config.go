package service

import (
	"context"
	"math/big"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// ConfigRepository stores what the Admin maintains around the ledger.
type ConfigRepository interface {
	AddPrice(ctx context.Context, adminID uuid.UUID, in domain.PriceInput) (domain.Price, error)
	Prices(ctx context.Context) ([]domain.Price, error)
	Recalculate(ctx context.Context, adminID uuid.UUID, from time.Time, provider, model *string) (domain.RepriceRun, error)
	RepriceRuns(ctx context.Context) ([]domain.RepriceRun, error)
	AddFXRate(ctx context.Context, adminID uuid.UUID, in domain.FXInput) (domain.FXRate, error)
	FXRates(ctx context.Context) ([]domain.FXRate, error)
	SetQuota(ctx context.Context, adminID uuid.UUID, in domain.QuotaInput) error
	Quotas(ctx context.Context, now time.Time) ([]domain.Quota, error)
	AddReconciliation(ctx context.Context, adminID uuid.UUID, in domain.ReconciliationInput) (domain.Reconciliation, error)
	Reconciliations(ctx context.Context) ([]domain.Reconciliation, error)
}

// Config manages prices, exchange rates, free quotas and reconciliations.
type Config struct {
	repo   ConfigRepository
	alerts *Alerts
	now    func() time.Time
}

func NewConfig(repo ConfigRepository, alerts *Alerts) *Config {
	return &Config{repo: repo, alerts: alerts, now: time.Now}
}

// WithClock replaces the clock, for tests.
func (c *Config) WithClock(now func() time.Time) *Config {
	c.now = now
	return c
}

var meters = []aiusage.Meter{
	aiusage.InputTokens, aiusage.CachedInputTokens, aiusage.OutputTokens, aiusage.AudioSeconds,
	aiusage.Characters, aiusage.VideoSeconds, aiusage.ContextualizationTokens,
}

var (
	pricePattern  = regexp.MustCompile(`^\d{1,10}(\.\d{1,10})?$`)
	fxPattern     = regexp.MustCompile(`^\d{1,8}(\.\d{1,4})?$`)
	quotaPattern  = regexp.MustCompile(`^\d{1,16}(\.\d{1,3})?$`)
	amountPattern = regexp.MustCompile(`^-?\d{1,16}(\.\d{1,4})?$`)
)

func invalid(message string) error { return apperror.New(apperror.CodeValidation, message) }

func positive(pattern *regexp.Regexp, v string) bool {
	n, ok := new(big.Rat).SetString(v)
	return pattern.MatchString(v) && ok && n.Sign() > 0
}

func named(values ...string) bool {
	for _, v := range values {
		if strings.TrimSpace(v) == "" || len(v) > 200 {
			return false
		}
	}
	return true
}

func validMeter(m string) bool { return slices.Contains(meters, aiusage.Meter(m)) }

// AddPrice appends a price version. It prices the calls that had no price and never changes a priced one.
func (c *Config) AddPrice(ctx context.Context, adminID uuid.UUID, in domain.PriceInput) (domain.Price, error) {
	switch {
	case !named(in.Provider, in.Model):
		return domain.Price{}, invalid("provider and model are required")
	case !validMeter(in.Meter):
		return domain.Price{}, invalid("unknown meter")
	case in.UnitSize <= 0:
		return domain.Price{}, invalid("unit_size must be positive")
	case !pricePattern.MatchString(in.USD):
		return domain.Price{}, invalid("usd must be a non-negative amount")
	case in.EffectiveFrom.IsZero():
		return domain.Price{}, invalid("effective_from is required")
	}
	price, err := c.repo.AddPrice(ctx, adminID, in)
	if err != nil {
		return domain.Price{}, err
	}
	logger.FromContext(ctx).Info("ai price added", logger.Op("aicost.price"), logger.String("admin_id", adminID.String()),
		logger.String("provider", in.Provider), logger.String("model", in.Model), logger.String("meter", in.Meter))
	return price, c.alerts.Check(ctx)
}

// Recalculate prices past calls again from a date, optionally for one provider or model.
func (c *Config) Recalculate(ctx context.Context, adminID uuid.UUID, from time.Time, provider, model *string) (domain.RepriceRun, error) {
	if from.IsZero() {
		return domain.RepriceRun{}, invalid("from is required")
	}
	run, err := c.repo.Recalculate(ctx, adminID, from, provider, model)
	if err != nil {
		return domain.RepriceRun{}, err
	}
	logger.FromContext(ctx).Info("ai cost recalculated", logger.Op("aicost.reprice"), logger.String("admin_id", adminID.String()),
		logger.Int("calls_changed", int(run.RowsChanged)))
	return run, c.alerts.Check(ctx)
}

func (c *Config) AddFXRate(ctx context.Context, adminID uuid.UUID, in domain.FXInput) (domain.FXRate, error) {
	if !positive(fxPattern, in.VNDPerUSD) || in.EffectiveAt.IsZero() || !named(in.Source) {
		return domain.FXRate{}, invalid("a positive vnd_per_usd, effective_at and source are required")
	}
	return c.repo.AddFXRate(ctx, adminID, in)
}

// SetQuota saves a free allowance. It is shown only: nothing is blocked when it is used up.
func (c *Config) SetQuota(ctx context.Context, adminID uuid.UUID, in domain.QuotaInput) ([]domain.Quota, error) {
	if !named(in.Provider) || !validMeter(in.Meter) || (in.Period != "day" && in.Period != "month") || !positive(quotaPattern, in.Limit) {
		return nil, invalid("provider, a known meter, period day or month and a positive limit are required")
	}
	if err := c.repo.SetQuota(ctx, adminID, in); err != nil {
		return nil, err
	}
	return c.Quotas(ctx)
}

func (c *Config) AddReconciliation(ctx context.Context, adminID uuid.UUID, in domain.ReconciliationInput) (domain.Reconciliation, error) {
	switch {
	case !named(in.Provider, in.Resource, in.Source) || len(in.DifferenceReason) > 1000:
		return domain.Reconciliation{}, invalid("provider, resource and source are required")
	case in.PeriodStart.IsZero() || in.PeriodEnd.Before(in.PeriodStart):
		return domain.Reconciliation{}, invalid("the period must end on or after its start")
	case !amountPattern.MatchString(in.Amount):
		return domain.Reconciliation{}, invalid("amount must be a decimal number")
	case in.Currency != "USD" && in.Currency != "VND":
		return domain.Reconciliation{}, invalid("currency must be USD or VND")
	case in.Currency == "VND" && in.VNDPerUSD == nil, in.VNDPerUSD != nil && !positive(fxPattern, *in.VNDPerUSD):
		return domain.Reconciliation{}, invalid("a VND amount needs a positive vnd_per_usd")
	}
	return c.repo.AddReconciliation(ctx, adminID, in)
}

func (c *Config) Prices(ctx context.Context) ([]domain.Price, error) { return c.repo.Prices(ctx) }

func (c *Config) RepriceRuns(ctx context.Context) ([]domain.RepriceRun, error) {
	return c.repo.RepriceRuns(ctx)
}

func (c *Config) FXRates(ctx context.Context) ([]domain.FXRate, error) { return c.repo.FXRates(ctx) }

func (c *Config) Quotas(ctx context.Context) ([]domain.Quota, error) {
	return c.repo.Quotas(ctx, c.now())
}

func (c *Config) Reconciliations(ctx context.Context) ([]domain.Reconciliation, error) {
	return c.repo.Reconciliations(ctx)
}
