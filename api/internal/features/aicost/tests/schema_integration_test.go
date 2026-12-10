//go:build integration

package tests

import "testing"

func TestAICostSchema(t *testing.T) {
	e := newEnv(t)

	if got := e.text(t, `SELECT usd::text FROM public.ai_price_rates WHERE provider = 'azure_foundry' AND model = 'gpt-5.4' AND meter = 'output_tokens'`); got != "15.0000000000" {
		t.Errorf("gpt-5.4 output price = %s", got)
	}
	if got := e.text(t, `SELECT string_agg(meter || ':' || limit_quantity::text, ',' ORDER BY meter) FROM public.ai_free_quotas WHERE provider = 'azure_speech' AND period = 'month'`); got != "audio_seconds:18000.000,characters:500000.000" {
		t.Errorf("speech quotas = %s", got)
	}

	alert := `INSERT INTO public.ai_cost_alerts (id, month, threshold_usd, total_usd, incomplete) VALUES (gen_random_uuid(), $1, 50, 50, false)`
	e.exec(t, alert, e.month)
	if _, err := e.pool.Exec(e.ctx, alert, e.month); err == nil {
		t.Error("a second unwithdrawn alert for the same month and threshold was accepted")
	}

	if _, err := e.pool.Exec(e.ctx, `INSERT INTO public.ai_reconciliations (id, provider, resource, period_start, period_end, amount, currency, environment_only, source, difference_reason, created_by)
		VALUES (gen_random_uuid(), 'groq', 'r', '2026-01-01', '2026-01-31', 1000, 'VND', true, 's', '', $1)`, e.admin); err == nil {
		t.Error("a VND reconciliation without a rate was accepted")
	}
}
