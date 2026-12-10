//go:build integration

package tests

import (
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/repository"
	"github.com/cog-forge/rolecue/api/internal/features/aicost/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

type ledger struct {
	*env
	repo   *repository.Repository
	alerts *service.Alerts
	svc    *service.Ledger
}

// newLedger is a service whose clock stands in the middle of the test month, with 1 USD per input token unit.
func newLedger(t *testing.T) *ledger {
	t.Helper()
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	alerts := service.NewAlerts(repo).WithClock(func() time.Time { return e.month.AddDate(0, 0, 14) })
	e.price(t, "m", aiusage.InputTokens, 1, "1", e.month.AddDate(-1, 0, 0))
	return &ledger{env: e, repo: repo, alerts: alerts, svc: service.NewLedger(repo, alerts)}
}

func (l *ledger) spend(t *testing.T, usd int64, sentAt time.Time) {
	t.Helper()
	c := completion(l.call("m", sentAt), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, usd))
	if err := l.svc.Finish(l.ctx, c); err != nil {
		t.Error(err)
	}
}

func (l *ledger) threshold(t *testing.T, usd string) {
	t.Helper()
	if _, err := l.alerts.SetThreshold(l.ctx, l.admin, &usd); err != nil {
		t.Fatal(err)
	}
}

func (l *ledger) alertList(t *testing.T) string {
	t.Helper()
	return l.text(t, `SELECT COALESCE(string_agg(threshold_usd::text || '/' || total_usd::text || '/' || incomplete::text, ',' ORDER BY created_at), '') FROM public.ai_cost_alerts WHERE month = $1`, l.month)
}

func TestReaching50RaisesOneAlert(t *testing.T) {
	l := newLedger(t)
	l.threshold(t, "50")
	l.spend(t, 45, l.month)
	if got := l.alertList(t); got != "" {
		t.Fatalf("alert below the threshold: %s", got)
	}
	l.spend(t, 5, l.month.Add(time.Hour))
	l.spend(t, 5, l.month.Add(2*time.Hour))
	if got := l.alertList(t); got != "50.00/50.0000000000/false" {
		t.Fatalf("alerts = %s", got)
	}
}

func TestConcurrentCrossingRaisesOne(t *testing.T) {
	l := newLedger(t)
	l.threshold(t, "50")
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() { l.spend(t, 3, l.month) })
	}
	wg.Wait()
	if got := l.text(t, `SELECT count(*)::text FROM public.ai_cost_alerts WHERE month = $1`, l.month); got != "1" {
		t.Fatalf("alerts = %s", got)
	}
}

func TestSavingAReachedThresholdAlertsAtOnce(t *testing.T) {
	l := newLedger(t)
	l.spend(t, 60, l.month)
	unknown := completion(l.call("m", l.month), aiusage.StatusUnknown)
	if err := l.svc.Finish(l.ctx, unknown); err != nil {
		t.Fatal(err)
	}
	state, err := l.alerts.SetThreshold(l.ctx, l.admin, new("50"))
	if err != nil {
		t.Fatal(err)
	}
	if got := l.alertList(t); got != "50.00/60.0000000000/true" {
		t.Fatalf("alerts = %s", got)
	}
	if state.USD == nil || *state.USD != "50.00" || !state.Reached || state.MonthTotalUSD != "60.0000000000" {
		t.Fatalf("%+v", state)
	}
}

func TestNoThresholdNoAlert(t *testing.T) {
	l := newLedger(t)
	l.threshold(t, "50")
	if _, err := l.alerts.SetThreshold(l.ctx, l.admin, nil); err != nil {
		t.Fatal(err)
	}
	l.spend(t, 60, l.month)
	if got := l.alertList(t); got != "" {
		t.Fatalf("alerts = %s", got)
	}
}

func TestCallSentLastMonthRaisesNothingForThisMonth(t *testing.T) {
	l := newLedger(t)
	l.threshold(t, "50")
	l.spend(t, 90, l.month.Add(-time.Second)) // finishes in the test month, billed in the one before
	if got := l.alertList(t); got != "" {
		t.Fatalf("alerts = %s", got)
	}
	state, err := l.alerts.Threshold(l.ctx)
	if err != nil {
		t.Fatal(err)
	}
	if state.MonthTotalUSD != "0" || state.Reached {
		t.Fatalf("%+v", state)
	}
}

func TestThresholdHistoryKeepsBeforeAndAfter(t *testing.T) {
	l := newLedger(t)
	l.threshold(t, "50")
	l.threshold(t, "70.5")
	state, err := l.alerts.Threshold(l.ctx)
	if err != nil {
		t.Fatal(err)
	}
	latest := state.History[0]
	if latest.FromUSD == nil || *latest.FromUSD != "50.00" || latest.ToUSD == nil || *latest.ToUSD != "70.50" || latest.ByName != "Cost Admin" || latest.At.IsZero() {
		t.Fatalf("%+v", latest)
	}
	list, err := l.alerts.List(l.ctx)
	if err != nil || list == nil {
		t.Fatalf("list: %v %v", list, err)
	}
}

func TestRejectsThreshold(t *testing.T) {
	l := newLedger(t)
	for i, bad := range []string{"0", "0.00", "-1", "1.234", "abc", "", "1e3", "50,5"} {
		_, err := l.alerts.SetThreshold(l.ctx, l.admin, &bad)
		if !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s %q: %v", strconv.Itoa(i), bad, err)
		}
	}
}
