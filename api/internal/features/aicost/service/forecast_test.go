package service

import (
	"testing"
	"time"
)

func TestForecast(t *testing.T) {
	noon := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	limit, small := "50", "40"
	base := ForecastInput{Now: noon, MonthTotal: "40", TodayTotal: "2", Threshold: &limit}

	f := Forecast(base) // AC-06: 4 USD a day, 60 hours to 50 USD
	if f.State != "ok" || f.DailyRateUSD != "4.0000000000" || f.SecondsToThreshold == nil || *f.SecondsToThreshold != 60*3600 ||
		f.MonthEndUSD == nil || *f.MonthEndUSD != "126.0000000000" || f.AtLeast {
		t.Fatalf("%+v", f)
	}

	unknown := base
	unknown.UnknownToday = 1
	if f = Forecast(unknown); f.State != "ok" || !f.AtLeast || f.UnknownCalls != 1 || f.SecondsToThreshold == nil {
		t.Fatalf("unknown calls: %+v", f)
	}
	unpriced := base
	unpriced.UnpricedToday = 1
	if f = Forecast(unpriced); f.State != "missing_price" || f.MonthEndUSD != nil || f.SecondsToThreshold != nil {
		t.Fatalf("unpriced: %+v", f)
	}
	reached := base
	reached.Threshold = &small
	if f = Forecast(reached); f.State != "reached" || f.SecondsToThreshold != nil {
		t.Fatalf("reached: %+v", f)
	}
	idle := base
	idle.TodayTotal = "0"
	if f = Forecast(idle); f.State != "no_spend_today" || f.MonthEndUSD == nil || *f.MonthEndUSD != "40.0000000000" {
		t.Fatalf("idle: %+v", f)
	}
	early := base
	early.Now = time.Date(2026, 12, 10, 0, 0, 30, 0, time.UTC)
	if f = Forecast(early); f.State != "no_spend_today" || f.SecondsToThreshold != nil {
		t.Fatalf("first minute: %+v", f)
	}
	late := base
	late.Now = time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)
	if f = Forecast(late); f.State != "not_this_month" || f.SecondsToThreshold != nil {
		t.Fatalf("month nearly over: %+v", f)
	}
	none := base
	none.Threshold = nil
	if f = Forecast(none); f.State != "ok" || f.SecondsToThreshold != nil || f.MonthEndUSD == nil {
		t.Fatalf("no threshold: %+v", f)
	}
}
