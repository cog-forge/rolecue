BEGIN;

DROP TABLE public.ai_free_quotas;
DROP TABLE public.ai_reconciliations;
DROP TABLE public.ai_reprice_runs;
DROP TABLE public.ai_cost_alerts;
DROP TABLE public.ai_cost_thresholds;
DROP TABLE public.ai_fx_rates;
DROP TABLE public.ai_price_rates;
DROP TABLE public.ai_usage_meters;
DROP TABLE public.ai_usage_calls;

COMMIT;
