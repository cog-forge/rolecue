//go:build integration

package tests

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/repository"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/google/uuid"
)

// price adds a rate for one of this test's models.
func (e *env) price(t *testing.T, model string, meter aiusage.Meter, unit int64, usd string, from time.Time) {
	t.Helper()
	e.exec(t, `INSERT INTO public.ai_price_rates (provider, model, meter, unit_size, usd, effective_from) VALUES ($1, $2, $3, $4, $5::numeric, $6)`,
		e.provider, model, string(meter), unit, usd, from)
}

func (e *env) call(model string, sentAt time.Time) aiusage.Call {
	return aiusage.Call{ID: uuid.New(), OperationID: uuid.New(), Task: "evaluation", Provider: e.provider, Model: model, SentAt: sentAt}
}

func completion(c aiusage.Call, status aiusage.Status, q ...aiusage.Quantity) aiusage.Completion {
	return aiusage.Completion{Call: c, Status: status, FinishedAt: c.SentAt.Add(time.Second), Quantities: q}
}

func (e *env) finish(t *testing.T, store aiusage.Store, c aiusage.Completion) {
	t.Helper()
	if err := store.Finish(e.ctx, c); err != nil {
		t.Fatal(err)
	}
}

func (e *env) cost(t *testing.T, id uuid.UUID) string {
	t.Helper()
	return e.text(t, `SELECT cost_usd::text FROM public.ai_usage_calls WHERE id = $1`, id)
}

func (e *env) total(t *testing.T) string {
	t.Helper()
	return e.text(t, `SELECT COALESCE(sum(cost_usd), 0)::text FROM public.ai_usage_calls WHERE provider = $1`, e.provider)
}

func tokens(in, out int64) []aiusage.Quantity {
	return []aiusage.Quantity{aiusage.Count(aiusage.InputTokens, in), aiusage.Count(aiusage.OutputTokens, out)}
}

// pricedModel registers 0.15 USD input and 0.60 USD output per 1M tokens.
func (e *env) pricedModel(t *testing.T, model string) {
	t.Helper()
	from := e.month.AddDate(-1, 0, 0)
	e.price(t, model, aiusage.InputTokens, 1_000_000, "0.15", from)
	e.price(t, model, aiusage.OutputTokens, 1_000_000, "0.60", from)
}

func TestFourGradingCallsCost(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.pricedModel(t, "m")
	for range 4 {
		c := e.call("m", e.month)
		if err := repo.Insert(e.ctx, c); err != nil {
			t.Fatal(err)
		}
		e.finish(t, repo, completion(c, aiusage.StatusSucceeded, tokens(2500, 400)...))
	}
	if got := e.total(t); got != "0.0024600000" {
		t.Fatalf("total = %s", got)
	}
}

func TestReplayKeepsTheTotal(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.pricedModel(t, "m")
	c := completion(e.call("m", e.month), aiusage.StatusSucceeded, tokens(1_000_000, 0)...)
	e.finish(t, repo, c) // no Insert first: Finish stores the missing call
	e.finish(t, repo, c)
	if err := repo.Insert(e.ctx, c.Call); err != nil {
		t.Fatal(err)
	}
	if got := e.total(t); got != "0.1500000000" {
		t.Fatalf("total = %s", got)
	}
	if got := e.text(t, `SELECT count(*)::text FROM public.ai_usage_meters WHERE call_id = $1`, c.Call.ID); got != "1" {
		t.Fatalf("meters = %s", got)
	}
}

func TestRateInForceAtSendTime(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.pricedModel(t, "m")
	e.price(t, "m", aiusage.InputTokens, 1_000_000, "9", e.month.Add(time.Hour))
	before := completion(e.call("m", e.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1_000_000))
	after := completion(e.call("m", e.month.Add(2*time.Hour)), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1_000_000))
	e.finish(t, repo, before)
	e.finish(t, repo, after)
	if a, b := e.cost(t, before.Call.ID), e.cost(t, after.Call.ID); a != "0.1500000000" || b != "9.0000000000" {
		t.Fatalf("before %s after %s", a, b)
	}
}

func TestNewestEntryWinsSameEffectiveDate(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.price(t, "m", aiusage.InputTokens, 1_000_000, "150", e.month)
	e.price(t, "m", aiusage.InputTokens, 1_000_000, "0.15", e.month)
	c := completion(e.call("m", e.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.InputTokens, 1_000_000))
	e.finish(t, repo, c)
	if got := e.cost(t, c.Call.ID); got != "0.1500000000" {
		t.Fatalf("cost = %s", got)
	}
}

func TestMissingRateIsNull(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.price(t, "m", aiusage.InputTokens, 1_000_000, "1", e.month)
	c := completion(e.call("m", e.month), aiusage.StatusSucceeded, tokens(10, 20)...)
	e.finish(t, repo, c)
	if got := e.cost(t, c.Call.ID); got != "null" {
		t.Fatalf("cost = %s, want null", got)
	}
	if got := e.text(t, `SELECT quantity::text FROM public.ai_usage_meters WHERE call_id = $1 AND meter = 'output_tokens'`, c.Call.ID); got != "20.000" {
		t.Fatalf("quantity = %s", got)
	}
}

func TestCachedFallsBackToInputRate(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.pricedModel(t, "m")
	c := completion(e.call("m", e.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.CachedInputTokens, 1_000_000))
	e.finish(t, repo, c)
	if got := e.cost(t, c.Call.ID); got != "0.1500000000" {
		t.Fatalf("without a cached rate: %s", got)
	}
	e.price(t, "m", aiusage.CachedInputTokens, 1_000_000, "0.05", e.month.AddDate(-2, 0, 0))
	d := completion(e.call("m", e.month), aiusage.StatusSucceeded, aiusage.Count(aiusage.CachedInputTokens, 1_000_000))
	e.finish(t, repo, d)
	if got := e.cost(t, d.Call.ID); got != "0.0500000000" {
		t.Fatalf("with a cached rate, even an older one: %s", got)
	}
}

func TestFailedCostsZeroAndUnknownIsNull(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	failed := completion(e.call("m", e.month), aiusage.StatusFailed)
	unknown := completion(e.call("m", e.month), aiusage.StatusUnknown)
	missing := completion(e.call("m", e.month), aiusage.StatusMissingUsage)
	for _, c := range []aiusage.Completion{failed, unknown, missing} {
		e.finish(t, repo, c)
	}
	if a, b, c := e.cost(t, failed.Call.ID), e.cost(t, unknown.Call.ID), e.cost(t, missing.Call.ID); a != "0.0000000000" || b != "null" || c != "null" {
		t.Fatalf("failed %s unknown %s missing %s", a, b, c)
	}
}

func TestRateOverrideAndSubSecondAudio(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	e.price(t, "audio", aiusage.AudioSeconds, 3600, "0.36", e.month)
	e.pricedModel(t, "token-model")
	c := completion(e.call("audio", e.month), aiusage.StatusSucceeded,
		aiusage.Duration(aiusage.AudioSeconds, 12500*time.Millisecond),
		aiusage.Quantity{Meter: aiusage.InputTokens, Thousandths: 1_000_000_000, RateProvider: e.provider, RateModel: "token-model"})
	e.finish(t, repo, c)
	if got := e.cost(t, c.Call.ID); got != "0.1512500000" {
		t.Fatalf("cost = %s", got)
	}
}

func TestRefLookup(t *testing.T) {
	e := newEnv(t)
	repo := repository.NewRepository(e.pool)
	c := e.call("video", e.month)
	c.InterviewID, c.Region = uuid.New(), "koreacentral"
	if err := repo.Insert(e.ctx, c); err != nil {
		t.Fatal(err)
	}
	ref := "video:" + uuid.NewString()
	if err := repo.Defer(e.ctx, c.ID, ref); err != nil {
		t.Fatal(err)
	}
	got, found, err := repo.FindByRef(e.ctx, ref)
	if err != nil || !found || got.ID != c.ID || got.InterviewID != c.InterviewID || got.Ref != ref || !got.SentAt.Equal(c.SentAt) {
		t.Fatalf("%v %v %+v", found, err, got)
	}
	if _, found, err := repo.FindByRef(e.ctx, "video:none"); err != nil || found {
		t.Fatalf("missing ref: %v %v", found, err)
	}
}
