//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	"github.com/cog-forge/rolecue/api/internal/features/aicost/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func newConfig(t *testing.T) (*ledger, *service.Config) {
	t.Helper()
	l := newLedger(t)
	return l, service.NewConfig(l.repo, l.alerts).WithClock(func() time.Time { return l.month.AddDate(0, 0, 14) })
}

func (l *ledger) priceInput(model, usd string, meter aiusage.Meter, from time.Time) domain.PriceInput {
	return domain.PriceInput{Provider: l.provider, Model: model, Meter: string(meter), UnitSize: 1_000_000, USD: usd, EffectiveFrom: from}
}

func TestAddingAPricePricesUnpricedRowsOnly(t *testing.T) {
	l, cfg := newConfig(t)
	priced := completion(l.call("m", l.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 3))
	unpriced := completion(l.call("new", l.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1_000_000))
	l.finish(t, l.svc, priced)
	l.finish(t, l.svc, unpriced)
	if _, err := cfg.AddPrice(l.ctx, l.admin, l.priceInput("new", "2", aiusage.InputTokens, l.month.AddDate(0, -1, 0))); err != nil {
		t.Fatal(err)
	}
	if _, err := cfg.AddPrice(l.ctx, l.admin, l.priceInput("m", "999", aiusage.InputTokens, l.month.AddDate(-1, 0, 0))); err != nil {
		t.Fatal(err)
	}
	if a, b := l.cost(t, priced.Call.ID), l.cost(t, unpriced.Call.ID); a != "3.0000000000" || b != "2.0000000000" {
		t.Fatalf("priced %s unpriced %s", a, b)
	}
}

func TestRecalculateFixesAMistypedPrice(t *testing.T) {
	l, cfg := newConfig(t)
	from := l.month.AddDate(0, -1, 0)
	if _, err := cfg.AddPrice(l.ctx, l.admin, l.priceInput("typo", "150", aiusage.InputTokens, from)); err != nil {
		t.Fatal(err)
	}
	call := completion(l.call("typo", l.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1_000_000))
	l.finish(t, l.svc, call)
	if _, err := cfg.AddPrice(l.ctx, l.admin, l.priceInput("typo", "0.15", aiusage.InputTokens, from)); err != nil {
		t.Fatal(err)
	}
	if got := l.cost(t, call.Call.ID); got != "150.0000000000" {
		t.Fatalf("saving a price must not change priced rows: %s", got)
	}
	run, err := cfg.Recalculate(l.ctx, l.admin, l.month, &l.provider, nil)
	if err != nil {
		t.Fatal(err)
	}
	if l.cost(t, call.Call.ID) != "0.1500000000" || run.RowsChanged != 1 || run.TotalBefore != "150.0000000000" || run.TotalAfter != "0.1500000000" {
		t.Fatalf("cost %s run %+v", l.cost(t, call.Call.ID), run)
	}
	again, err := cfg.Recalculate(l.ctx, l.admin, l.month, &l.provider, nil)
	if err != nil || again.RowsChanged != 0 {
		t.Fatalf("a second run changes nothing: %+v %v", again, err)
	}
	runs, err := cfg.RepriceRuns(l.ctx)
	if err != nil || len(runs) < 2 || runs[0].ByName != "Cost Admin" {
		t.Fatalf("%+v %v", runs, err)
	}
}

func TestRecalculateWithdrawsAFalseAlertAndARealOneRaisesAgain(t *testing.T) {
	l, cfg := newConfig(t)
	from := l.month.AddDate(0, -1, 0)
	if _, err := cfg.AddPrice(l.ctx, l.admin, l.priceInput("typo", "150", aiusage.InputTokens, from)); err != nil {
		t.Fatal(err)
	}
	l.threshold(t, "50")
	l.finish(t, l.svc, completion(l.call("typo", l.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1_000_000)))
	open := `SELECT count(*)::text FROM public.ai_cost_alerts WHERE month = $1 AND withdrawn_at IS NULL`
	if got := l.text(t, open, l.month); got != "1" {
		t.Fatalf("open alerts = %s", got)
	}
	if _, err := cfg.AddPrice(l.ctx, l.admin, l.priceInput("typo", "0.15", aiusage.InputTokens, from)); err != nil {
		t.Fatal(err)
	}
	if _, err := cfg.Recalculate(l.ctx, l.admin, l.month, &l.provider, nil); err != nil {
		t.Fatal(err)
	}
	if got := l.text(t, open, l.month); got != "0" {
		t.Fatalf("the false alert stayed open: %s", got)
	}
	l.spend(t, 60, l.month)
	if got := l.text(t, open, l.month); got != "1" {
		t.Fatalf("the real crossing raised no alert: %s", got)
	}
}

func TestRecalculateWithoutRateLeavesNull(t *testing.T) {
	l, cfg := newConfig(t)
	call := completion(l.call("unlisted", l.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 10))
	l.finish(t, l.svc, call)
	run, err := cfg.Recalculate(l.ctx, l.admin, l.month, &l.provider, nil)
	if err != nil || run.RowsChanged != 0 || l.cost(t, call.Call.ID) != "null" {
		t.Fatalf("%+v %v %s", run, err, l.cost(t, call.Call.ID))
	}
}

func TestQuotaUsedCountsTheCurrentPeriodOnly(t *testing.T) {
	l, cfg := newConfig(t)
	audio := func(sent time.Time, d time.Duration) {
		l.finish(t, l.svc, completion(l.call("stt", sent), aiusage.StatusSucceeded, aiusage.Duration(aiusage.AudioSeconds, d)))
	}
	audio(l.month, time.Hour)
	audio(l.month.AddDate(0, 0, 14), 30*time.Second) // "today" for the service clock
	audio(l.month.Add(-time.Hour), time.Hour)        // last month
	for _, period := range []string{"month", "day"} {
		if _, err := cfg.SetQuota(l.ctx, l.admin, domain.QuotaInput{Provider: l.provider, Meter: "audio_seconds", Period: period, Limit: "18000"}); err != nil {
			t.Fatal(err)
		}
	}
	quotas, err := cfg.Quotas(l.ctx)
	if err != nil {
		t.Fatal(err)
	}
	used := map[string]string{}
	for _, q := range quotas {
		if q.Provider == l.provider {
			used[q.Period] = q.Used
		}
	}
	if used["month"] != "3630.000" || used["day"] != "30.000" {
		t.Fatalf("%v", used)
	}
}

func TestFXAndReconciliationAreStored(t *testing.T) {
	l, cfg := newConfig(t)
	if _, err := cfg.AddFXRate(l.ctx, l.admin, domain.FXInput{VNDPerUSD: "26000", EffectiveAt: l.month, Source: "Vietcombank"}); err != nil {
		t.Fatal(err)
	}
	rate := "26000"
	saved, err := cfg.AddReconciliation(l.ctx, l.admin, domain.ReconciliationInput{
		Provider: l.provider, Resource: "res", PeriodStart: l.month, PeriodEnd: l.month.AddDate(0, 1, -1),
		Amount: "1000000", Currency: "VND", VNDPerUSD: &rate, EnvironmentOnly: true, Source: "invoice", DifferenceReason: "credit",
	})
	if err != nil || saved.Amount != "1000000.0000" || saved.ByName != "Cost Admin" {
		t.Fatalf("%+v %v", saved, err)
	}
	list, err := cfg.Reconciliations(l.ctx)
	if err != nil || len(list) == 0 {
		t.Fatalf("%v %v", list, err)
	}
	rates, err := cfg.FXRates(l.ctx)
	if err != nil || len(rates) == 0 {
		t.Fatalf("%v %v", rates, err)
	}
}

func TestConfigValidation(t *testing.T) {
	l, cfg := newConfig(t)
	price := l.priceInput("m", "1", aiusage.InputTokens, l.month)
	bad := map[string]error{}
	p := price
	p.USD = "-1"
	_, bad["negative price"] = cfg.AddPrice(l.ctx, l.admin, p)
	p = price
	p.UnitSize = 0
	_, bad["unit 0"] = cfg.AddPrice(l.ctx, l.admin, p)
	p = price
	p.Meter = "bananas"
	_, bad["unknown meter"] = cfg.AddPrice(l.ctx, l.admin, p)
	p = price
	p.Model = " "
	_, bad["blank model"] = cfg.AddPrice(l.ctx, l.admin, p)
	_, bad["fx 0"] = cfg.AddFXRate(l.ctx, l.admin, domain.FXInput{VNDPerUSD: "0", EffectiveAt: l.month, Source: "s"})
	_, bad["quota 0"] = cfg.SetQuota(l.ctx, l.admin, domain.QuotaInput{Provider: l.provider, Meter: "characters", Period: "month", Limit: "0"})
	_, bad["period"] = cfg.SetQuota(l.ctx, l.admin, domain.QuotaInput{Provider: l.provider, Meter: "characters", Period: "year", Limit: "1"})
	_, bad["vnd without rate"] = cfg.AddReconciliation(l.ctx, l.admin, domain.ReconciliationInput{
		Provider: "p", Resource: "r", PeriodStart: l.month, PeriodEnd: l.month, Amount: "1", Currency: "VND", Source: "s"})
	_, bad["end before start"] = cfg.AddReconciliation(l.ctx, l.admin, domain.ReconciliationInput{
		Provider: "p", Resource: "r", PeriodStart: l.month, PeriodEnd: l.month.AddDate(0, 0, -1), Amount: "1", Currency: "USD", Source: "s"})
	_, bad["no from"] = cfg.Recalculate(l.ctx, l.admin, time.Time{}, nil, nil)
	for name, err := range bad {
		if !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: %v", name, err)
		}
	}
}
