-- Monthly threshold and its alerts (KAN-396). The threshold table is append-only: the latest row is in force.

-- name: InsertThreshold :exec
INSERT INTO public.ai_cost_thresholds (usd, updated_by) VALUES (sqlc.narg(usd)::text::numeric, @updated_by);

-- name: CurrentThreshold :one
SELECT COALESCE(usd::text, '')::text AS usd FROM public.ai_cost_thresholds ORDER BY created_at DESC, id DESC LIMIT 1;

-- name: ThresholdHistory :many
SELECT COALESCE((lag(t.usd) OVER w)::text, '')::text AS from_usd, COALESCE(t.usd::text, '')::text AS to_usd,
       COALESCE(u.name, '')::text AS by_name, t.created_at
FROM public.ai_cost_thresholds t
LEFT JOIN public.users u ON u.id = t.updated_by
WINDOW w AS (ORDER BY t.created_at, t.id)
ORDER BY t.created_at DESC, t.id DESC
LIMIT 100;

-- name: SpendBetween :one
SELECT COALESCE(sum(cost_usd), 0)::text AS total_usd FROM public.ai_usage_calls WHERE sent_at >= @from_at AND sent_at < @to_at;

-- Raises the month's alert when its total is at or above the threshold in force. The partial unique key makes
-- it one alert per month and threshold however many callers run it.
-- name: RaiseAlert :exec
INSERT INTO public.ai_cost_alerts (id, month, threshold_usd, total_usd, incomplete)
SELECT @id, @month::date, t.usd, s.total, s.incomplete
FROM (SELECT usd FROM public.ai_cost_thresholds ORDER BY created_at DESC, id DESC LIMIT 1) AS t,
     (SELECT COALESCE(sum(cost_usd), 0) AS total,
             count(*) FILTER (WHERE status IN ('unknown', 'missing_usage') OR (status = 'succeeded' AND cost_usd IS NULL)) > 0 AS incomplete
      FROM public.ai_usage_calls WHERE sent_at >= @from_at AND sent_at < @to_at) AS s
WHERE t.usd IS NOT NULL AND s.total >= t.usd
ON CONFLICT DO NOTHING;

-- name: ListAlerts :many
SELECT id, month, threshold_usd::text AS threshold_usd, total_usd::text AS total_usd, incomplete, created_at, withdrawn_at
FROM public.ai_cost_alerts
ORDER BY month DESC, created_at DESC
LIMIT 200;
