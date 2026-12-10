//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	"github.com/cog-forge/rolecue/api/internal/features/aicost/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func newReport(t *testing.T, now func(*ledger) time.Time) (*ledger, *service.Config, *service.Report) {
	t.Helper()
	l, cfg := newConfig(t)
	report := service.NewReport(l.repo, l.alerts, "test").WithClock(func() time.Time { return now(l) })
	return l, cfg, report
}

func midMonth(l *ledger) time.Time { return l.month.AddDate(0, 0, 14) }

func (l *ledger) filter(days int) service.Filter {
	return service.Filter{From: l.month, To: l.month.AddDate(0, 0, days), Provider: l.provider}
}

// spendAs records usd of a task at an instant.
func (l *ledger) spendAs(t *testing.T, task string, usd int64, at time.Time) uuid.UUID {
	t.Helper()
	c := l.call("m", at)
	c.Task = task
	l.finish(t, l.svc, completion(c, aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, usd)))
	return c.ID
}

func TestSummaryChartTableAndCallsAgree(t *testing.T) {
	l, _, report := newReport(t, midMonth)
	l.spendAs(t, "evaluation", 3, l.month.Add(time.Hour))
	l.spendAs(t, "tts_interviewer", 5, l.month.AddDate(0, 0, 8))
	l.finish(t, l.svc, completion(l.call("m", l.month.Add(time.Hour)), aiusage.StatusUnknown))
	l.finish(t, l.svc, completion(l.call("unlisted", l.month.Add(time.Hour)), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1)))
	l.finish(t, l.svc, completion(l.call("m", l.month.Add(time.Hour)), aiusage.StatusMissingUsage))

	summary, err := report.Summary(l.ctx, l.filter(14))
	if err != nil {
		t.Fatal(err)
	}
	want := domain.Counts{Calls: 5, Unknown: 1, MissingUsage: 1, Unpriced: 1}
	if summary.TotalUSD != "8.0000000000" || summary.Counts != want || summary.Environment != "test" {
		t.Fatalf("%+v", summary)
	}
	if summary.TopDriver == nil || summary.TopDriver.Key != "tts_interviewer" {
		t.Fatalf("top driver %+v", summary.TopDriver)
	}
	for _, bucket := range []string{"day", "week"} {
		series, err := report.Series(l.ctx, l.filter(14), bucket, "task")
		if err != nil {
			t.Fatal(err)
		}
		total := ""
		sum := 0
		for _, b := range series {
			total = b.TotalUSD
			if total != "0.0000000000" {
				sum++
			}
		}
		if sum != 2 || (bucket == "day" && len(series) != 14) {
			t.Fatalf("%s buckets %d with spend %d", bucket, len(series), sum)
		}
	}
	rows, err := report.Breakdown(l.ctx, l.filter(14), "task")
	if err != nil {
		t.Fatal(err)
	}
	if rows[0].Key != "tts_interviewer" || rows[0].USD != "5.0000000000" {
		t.Fatalf("%+v", rows)
	}
	meterRows, err := report.Breakdown(l.ctx, l.filter(14), "meter")
	if err != nil || len(meterRows) != 1 || meterRows[0].USD != "8.0000000000" || *meterRows[0].Quantity != "9.000" {
		t.Fatalf("%+v %v", meterRows, err)
	}
	page, err := report.Calls(l.ctx, l.filter(14), 1, 2)
	if err != nil || page.Total != 5 || len(page.Items) != 2 || page.Items[0].Task != "tts_interviewer" {
		t.Fatalf("%+v %v", page, err)
	}
	detail, err := report.Call(l.ctx, page.Items[0].ID)
	if err != nil || len(detail.Meters) != 1 || *detail.Meters[0].USDPerUnit != "1.0000000000" || detail.Meters[0].Quantity != "5.000" {
		t.Fatalf("%+v %v", detail, err)
	}
}

func TestVNDAcrossTwoRates(t *testing.T) { // AC-09
	l, cfg, report := newReport(t, midMonth)
	rate := func(v string, from time.Time) {
		if _, err := cfg.AddFXRate(l.ctx, l.admin, domain.FXInput{VNDPerUSD: v, EffectiveAt: from, Source: "test"}); err != nil {
			t.Fatal(err)
		}
	}
	rate("25000", l.month)
	rate("26000", l.month.AddDate(0, 0, 2))
	l.spendAs(t, "a", 1, l.month.Add(time.Hour))
	l.spendAs(t, "a", 1, l.month.AddDate(0, 0, 3))
	check := func() {
		summary, err := report.Summary(l.ctx, l.filter(14))
		if err != nil {
			t.Fatal(err)
		}
		if summary.TotalVND == nil || *summary.TotalVND != "51000.0000000000" || !summary.MixedFX || summary.FX == nil {
			t.Fatalf("%+v", summary)
		}
	}
	check()
	rate("99000", l.month.AddDate(0, 0, 5))
	check()
}

func TestMissingRateKeepsUSD(t *testing.T) {
	long := time.Date(1991, 3, 1, 0, 0, 0, 0, time.UTC) // before any exchange rate
	l, _, report := newReport(t, midMonth)
	l.price(t, "old", aiusage.InputTokens, 1, "1", long)
	c := l.call("old", long.Add(time.Hour))
	l.finish(t, l.svc, completion(c, aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 2)))
	summary, err := report.Summary(l.ctx, service.Filter{From: long, To: long.AddDate(0, 0, 1), Provider: l.provider})
	if err != nil || summary.TotalUSD != "2.0000000000" || summary.TotalVND != nil {
		t.Fatalf("%+v %v", summary, err)
	}
}

func TestPreviousPeriodHasTheSameElapsedLength(t *testing.T) {
	l, _, report := newReport(t, midMonth)
	previous := l.month.AddDate(0, -1, 0)
	l.spendAs(t, "a", 7, previous.Add(time.Hour))
	l.spendAs(t, "a", 100, previous.AddDate(0, 0, 20)) // outside the first 10 days
	l.spendAs(t, "a", 9, l.month.Add(time.Hour))
	summary, err := report.Summary(l.ctx, l.filter(10))
	if err != nil {
		t.Fatal(err)
	}
	if !summary.Previous.From.Equal(previous) || !summary.Previous.To.Equal(previous.AddDate(0, 0, 10)) || summary.Previous.TotalUSD != "7.0000000000" {
		t.Fatalf("%+v", summary.Previous)
	}
}

func TestOldSentCallsBecomeUnknownAndDeferredOnesStayPending(t *testing.T) {
	l, _, report := newReport(t, midMonth)
	now := midMonth(l)
	for _, c := range []struct {
		age time.Duration
		ref string
	}{{time.Minute, ""}, {time.Hour, ""}, {time.Hour, "video:" + uuid.NewString()}, {48 * time.Hour, "video:" + uuid.NewString()}} {
		call := l.call("m", now.Add(-c.age))
		if err := l.repo.Insert(l.ctx, call); err != nil {
			t.Fatal(err)
		}
		if c.ref != "" {
			if err := l.repo.Defer(l.ctx, call.ID, c.ref); err != nil {
				t.Fatal(err)
			}
		}
	}
	summary, err := report.Summary(l.ctx, l.filter(20))
	if err != nil || summary.Counts.Pending != 2 || summary.Counts.Unknown != 2 {
		t.Fatalf("%+v %v", summary.Counts, err)
	}
}

func TestReconciledShowsOnlyWhenEveryProviderIsCovered(t *testing.T) {
	l, cfg, report := newReport(t, midMonth)
	l.spendAs(t, "a", 4, l.month.Add(time.Hour))
	record := func(from, to time.Time) {
		if _, err := cfg.AddReconciliation(l.ctx, l.admin, domain.ReconciliationInput{Provider: l.provider, Resource: "r",
			PeriodStart: from, PeriodEnd: to, Amount: "3.5", Currency: "USD", EnvironmentOnly: true, Source: "invoice"}); err != nil {
			t.Fatal(err)
		}
	}
	record(l.month, l.month.AddDate(0, 0, 4))
	summary, err := report.Summary(l.ctx, l.filter(10))
	if err != nil || summary.Reconciled != nil {
		t.Fatalf("partly covered: %+v %v", summary.Reconciled, err)
	}
	record(l.month.AddDate(0, 0, 5), l.month.AddDate(0, 0, 9))
	summary, err = report.Summary(l.ctx, l.filter(10))
	if err != nil || summary.Reconciled == nil || summary.Reconciled.USD != "7.0000000000" {
		t.Fatalf("covered: %+v %v", summary.Reconciled, err)
	}
}

func TestForecastFromTheLedger(t *testing.T) {
	noon := func(l *ledger) time.Time { return l.month.AddDate(0, 0, 9).Add(12 * time.Hour) }
	l, _, report := newReport(t, noon)
	l.threshold(t, "50")
	f, err := report.Forecast(l.ctx)
	if err != nil || f.State != "no_spend_today" || f.ThresholdUSD == nil {
		t.Fatalf("%+v %v", f, err)
	}
	l.spendAs(t, "a", 38, l.month)
	l.spendAs(t, "a", 2, noon(l).Add(-time.Hour))
	f, err = report.Forecast(l.ctx)
	if err != nil || f.State != "ok" || f.MonthTotalUSD != "40.0000000000" || f.SecondsToThreshold == nil || *f.SecondsToThreshold != 60*3600 {
		t.Fatalf("%+v %v", f, err)
	}
}

func TestReportRejectsBadViews(t *testing.T) {
	l, _, report := newReport(t, midMonth)
	_, badBucket := report.Series(l.ctx, l.filter(2), "hour", "task")
	_, badGroup := report.Breakdown(l.ctx, l.filter(2), "colour")
	_, badSize := report.Calls(l.ctx, l.filter(2), 1, 500)
	_, badPage := report.Calls(l.ctx, l.filter(2), 0, 50)
	for name, err := range map[string]error{"bucket": badBucket, "group": badGroup, "size": badSize, "page": badPage} {
		if !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := report.Call(l.ctx, uuid.New()); !apperror.IsCode(err, apperror.CodeAICallNotFound) {
		t.Errorf("unknown call: %v", err)
	}
}
