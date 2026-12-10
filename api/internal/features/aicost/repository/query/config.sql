-- Prices, recalculation, exchange rates, free quotas and reconciliations (KAN-396).

-- name: InsertPrice :one
INSERT INTO public.ai_price_rates (provider, model, meter, unit_size, usd, effective_from, created_by)
VALUES (@provider, @model, @meter, @unit_size, sqlc.arg(usd)::text::numeric, @effective_from, sqlc.narg(created_by))
RETURNING id, provider, model, meter, unit_size, usd::text AS usd, effective_from, created_at;

-- name: ListPrices :many
SELECT p.id, p.provider, p.model, p.meter, p.unit_size, p.usd::text AS usd, p.effective_from, p.created_at,
       COALESCE(u.name, '')::text AS by_name
FROM public.ai_price_rates p
LEFT JOIN public.users u ON u.id = p.created_by
ORDER BY p.provider, p.model, p.meter, p.effective_from DESC, p.created_at DESC;

-- name: UserName :one
SELECT COALESCE((SELECT name FROM public.users WHERE id = @user_id), '')::text;

-- name: LockRepricing :exec
SELECT pg_advisory_xact_lock(hashtextextended('ai_reprice', 0));

-- Prices meters again with the rate in force when each call was sent, and returns the calls it changed. With
-- only_unpriced it touches meters that have no rate and never changes a priced one. A meter no rate matches is
-- left as it is.
-- name: RepriceMeters :many
WITH resolved AS (
    SELECT m.call_id, m.line, r.id AS rate_id, (m.quantity * r.usd / r.unit_size)::numeric(20, 10) AS cost
    FROM public.ai_usage_meters m
    JOIN public.ai_usage_calls c ON c.id = m.call_id AND c.status = 'succeeded'
    CROSS JOIN LATERAL (
        SELECT p.id, p.usd, p.unit_size FROM public.ai_price_rates p
        WHERE p.provider = m.rate_provider AND p.model = m.rate_model AND p.effective_from <= c.sent_at
          AND (p.meter = m.meter OR (m.meter = 'cached_input_tokens' AND p.meter = 'input_tokens'))
        ORDER BY (p.meter = m.meter) DESC, p.effective_from DESC, p.created_at DESC
        LIMIT 1
    ) AS r
    WHERE c.sent_at >= @from_at
      AND (NOT @only_unpriced::boolean OR m.rate_id IS NULL)
      AND (sqlc.narg(provider)::text IS NULL OR m.rate_provider = sqlc.narg(provider)::text)
      AND (sqlc.narg(model)::text IS NULL OR m.rate_model = sqlc.narg(model)::text)
)
UPDATE public.ai_usage_meters m
SET rate_id = resolved.rate_id, cost_usd = resolved.cost
FROM resolved
WHERE m.call_id = resolved.call_id AND m.line = resolved.line
  AND (m.rate_id IS DISTINCT FROM resolved.rate_id OR m.cost_usd IS DISTINCT FROM resolved.cost)
RETURNING m.call_id;

-- name: RefreshCallCosts :exec
UPDATE public.ai_usage_calls c
SET cost_usd = (
    SELECT CASE WHEN count(*) FILTER (WHERE m.cost_usd IS NULL) > 0 THEN NULL ELSE COALESCE(sum(m.cost_usd), 0) END
    FROM public.ai_usage_meters m WHERE m.call_id = c.id)
WHERE c.id = ANY(@ids::uuid[]) AND c.status = 'succeeded';

-- Withdraws the alerts from from_month on whose month no longer reaches the threshold they were raised for.
-- name: WithdrawAlerts :exec
UPDATE public.ai_cost_alerts a
SET withdrawn_at = clock_timestamp()
WHERE a.withdrawn_at IS NULL AND a.month >= @from_month::date
  AND (SELECT COALESCE(sum(c.cost_usd), 0) FROM public.ai_usage_calls c
       WHERE c.sent_at >= (a.month::timestamp AT TIME ZONE 'UTC')
         AND c.sent_at < ((a.month + interval '1 month') AT TIME ZONE 'UTC')) < a.threshold_usd;

-- name: InsertRepriceRun :one
INSERT INTO public.ai_reprice_runs (from_at, provider, model, rows_changed, total_before, total_after, run_by)
VALUES (@from_at, sqlc.narg(provider), sqlc.narg(model), @rows_changed, sqlc.arg(total_before)::text::numeric, sqlc.arg(total_after)::text::numeric, @run_by)
RETURNING id, created_at;

-- name: ListRepriceRuns :many
SELECT r.id, r.from_at, r.provider, r.model, r.rows_changed, r.total_before::text AS total_before,
       r.total_after::text AS total_after, r.created_at, COALESCE(u.name, '')::text AS by_name
FROM public.ai_reprice_runs r
LEFT JOIN public.users u ON u.id = r.run_by
ORDER BY r.created_at DESC
LIMIT 100;

-- name: InsertFXRate :one
INSERT INTO public.ai_fx_rates (vnd_per_usd, effective_at, source, created_by)
VALUES (sqlc.arg(vnd_per_usd)::text::numeric, @effective_at, @source, sqlc.narg(created_by))
RETURNING id, vnd_per_usd::text AS vnd_per_usd, effective_at, source, created_at;

-- name: ListFXRates :many
SELECT f.id, f.vnd_per_usd::text AS vnd_per_usd, f.effective_at, f.source, f.created_at, COALESCE(u.name, '')::text AS by_name
FROM public.ai_fx_rates f
LEFT JOIN public.users u ON u.id = f.created_by
ORDER BY f.effective_at DESC, f.created_at DESC
LIMIT 200;

-- name: UpsertQuota :exec
INSERT INTO public.ai_free_quotas (provider, meter, period, limit_quantity, updated_by)
VALUES (@provider, @meter, @period, sqlc.arg(limit_quantity)::text::numeric, sqlc.narg(updated_by))
ON CONFLICT (provider, meter, period)
DO UPDATE SET limit_quantity = EXCLUDED.limit_quantity, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp();

-- name: ListQuotas :many
SELECT q.provider, q.meter, q.period, q.limit_quantity::text AS limit_quantity,
       (SELECT COALESCE(sum(m.quantity), 0)::numeric(20, 3)::text
        FROM public.ai_usage_calls c
        JOIN public.ai_usage_meters m ON m.call_id = c.id
        WHERE c.provider = q.provider AND m.meter = q.meter
          AND c.sent_at >= CASE q.period WHEN 'day' THEN @day_start::timestamptz ELSE @month_start::timestamptz END
          AND c.sent_at < CASE q.period WHEN 'day' THEN @day_end::timestamptz ELSE @month_end::timestamptz END
       )::text AS used
FROM public.ai_free_quotas q
ORDER BY q.provider, q.meter, q.period;

-- name: InsertReconciliation :one
INSERT INTO public.ai_reconciliations
    (provider, resource, period_start, period_end, amount, currency, vnd_per_usd, environment_only, source, difference_reason, created_by)
VALUES (@provider, @resource, @period_start, @period_end, sqlc.arg(amount)::text::numeric, @currency, sqlc.narg(vnd_per_usd)::text::numeric,
        @environment_only, @source, @difference_reason, @created_by)
RETURNING id, amount::text AS amount, COALESCE(vnd_per_usd::text, '')::text AS vnd_per_usd, created_at;

-- name: ListReconciliations :many
SELECT r.id, r.provider, r.resource, r.period_start, r.period_end, r.amount::text AS amount, r.currency,
       COALESCE(r.vnd_per_usd::text, '')::text AS vnd_per_usd, r.environment_only, r.source, r.difference_reason,
       r.created_at, COALESCE(u.name, '')::text AS by_name
FROM public.ai_reconciliations r
LEFT JOIN public.users u ON u.id = r.created_by
ORDER BY r.period_start DESC, r.created_at DESC
LIMIT 500;
