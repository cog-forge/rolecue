package service

import (
	"math/big"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
)

// ForecastInput is what today's pace is projected from. Amounts are decimal USD.
type ForecastInput struct {
	Now           time.Time
	MonthTotal    string
	TodayTotal    string
	Threshold     *string
	UnknownToday  int
	UnpricedToday int
}

// Forecast projects the month at the rate spent since 00:00 UTC today. A missing price today makes the rate
// meaningless; calls of unknown cost only make it a lower bound.
func Forecast(in ForecastInput) domain.Forecast {
	now := in.Now.UTC()
	y, m, d := now.Date()
	elapsed := now.Sub(time.Date(y, m, d, 0, 0, 0, 0, time.UTC))
	left := time.Date(y, m+1, 1, 0, 0, 0, 0, time.UTC).Sub(now)

	month, today := amount(in.MonthTotal), amount(in.TodayTotal)
	f := domain.Forecast{
		AsOf: now, MonthTotalUSD: money(month), TodayUSD: money(today), HourlyRateUSD: money(new(big.Rat)),
		DailyRateUSD: money(new(big.Rat)), ThresholdUSD: in.Threshold, UnknownCalls: in.UnknownToday, AtLeast: in.UnknownToday > 0,
	}
	if in.UnpricedToday > 0 {
		f.State = "missing_price"
		return f
	}
	rate := new(big.Rat) // USD per second
	if elapsed >= time.Minute {
		rate.Quo(today, big.NewRat(int64(elapsed/time.Second), 1))
	}
	f.HourlyRateUSD = money(new(big.Rat).Mul(rate, big.NewRat(3600, 1)))
	f.DailyRateUSD = money(new(big.Rat).Mul(rate, big.NewRat(86400, 1)))
	end := new(big.Rat).Add(month, new(big.Rat).Mul(rate, big.NewRat(int64(left/time.Second), 1)))
	f.MonthEndUSD = new(money(end))

	switch {
	case in.Threshold != nil && month.Cmp(amount(*in.Threshold)) >= 0:
		f.State = "reached"
	case rate.Sign() == 0:
		f.State = "no_spend_today"
	case in.Threshold == nil:
		f.State = "ok"
	default:
		wait := new(big.Rat).Quo(new(big.Rat).Sub(amount(*in.Threshold), month), rate)
		seconds := new(big.Int).Quo(wait.Num(), wait.Denom()).Int64()
		if seconds > int64(left/time.Second) {
			f.State = "not_this_month"
		} else {
			f.State, f.SecondsToThreshold = "ok", &seconds
		}
	}
	return f
}

// amount parses a decimal string; an empty or unreadable one is zero.
func amount(v string) *big.Rat {
	if r, ok := new(big.Rat).SetString(v); ok {
		return r
	}
	return new(big.Rat)
}

// money is the one decimal form every amount leaves the service in.
func money(r *big.Rat) string { return r.FloatString(10) }
