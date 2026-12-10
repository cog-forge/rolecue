-- Reads for the Admin cost report (KAN-396). The service aggregates these rows, so the summary, chart, tables
-- and CSV of one filter are the same calls.

-- Each call with the exchange rate in force when it was sent.
-- name: ListUsage :many
SELECT c.id, c.operation_id, c.sent_at, c.finished_at, c.task, c.interview_id, c.provider, c.model, c.region, c.status,
       c.reason, c.provider_request_id, (c.ref IS NOT NULL)::boolean AS deferred,
       COALESCE(c.cost_usd::text, '')::text AS cost_usd,
       COALESCE((c.cost_usd * f.vnd_per_usd)::numeric(30, 10)::text, '')::text AS cost_vnd,
       COALESCE(f.vnd_per_usd::text, '')::text AS vnd_per_usd,
       COALESCE(f.source, '')::text AS fx_source
FROM public.ai_usage_calls c
LEFT JOIN LATERAL (
    SELECT vnd_per_usd, source FROM public.ai_fx_rates x
    WHERE x.effective_at <= c.sent_at ORDER BY x.effective_at DESC, x.created_at DESC LIMIT 1
) AS f ON true
WHERE c.sent_at >= @from_at AND c.sent_at < @to_at
  AND (sqlc.narg(provider)::text IS NULL OR c.provider = sqlc.narg(provider)::text)
  AND (sqlc.narg(model)::text IS NULL OR c.model = sqlc.narg(model)::text)
  AND (sqlc.narg(task)::text IS NULL OR c.task = sqlc.narg(task)::text)
  AND (sqlc.narg(interview_id)::uuid IS NULL OR c.interview_id = sqlc.narg(interview_id)::uuid)
  AND (sqlc.narg(id)::uuid IS NULL OR c.id = sqlc.narg(id)::uuid)
ORDER BY c.sent_at DESC, c.id
LIMIT @max_rows;

-- name: ListUsageMeters :many
SELECT m.call_id, m.meter, m.quantity::text AS quantity, COALESCE(m.cost_usd::text, '')::text AS cost_usd,
       COALESCE(p.unit_size, 0)::bigint AS unit_size, COALESCE(p.usd::text, '')::text AS usd_per_unit
FROM public.ai_usage_meters m
JOIN public.ai_usage_calls c ON c.id = m.call_id
LEFT JOIN public.ai_price_rates p ON p.id = m.rate_id
WHERE c.sent_at >= @from_at AND c.sent_at < @to_at
  AND (sqlc.narg(provider)::text IS NULL OR c.provider = sqlc.narg(provider)::text)
  AND (sqlc.narg(model)::text IS NULL OR c.model = sqlc.narg(model)::text)
  AND (sqlc.narg(task)::text IS NULL OR c.task = sqlc.narg(task)::text)
  AND (sqlc.narg(interview_id)::uuid IS NULL OR c.interview_id = sqlc.narg(interview_id)::uuid)
  AND (sqlc.narg(id)::uuid IS NULL OR c.id = sqlc.narg(id)::uuid)
ORDER BY m.call_id, m.line;

-- name: HasUsageBy :one
SELECT EXISTS (SELECT 1 FROM public.ai_usage_calls WHERE sent_at <= @at_time);

-- name: FXInForce :one
SELECT vnd_per_usd::text AS vnd_per_usd, effective_at, source FROM public.ai_fx_rates
WHERE effective_at <= @at_time ORDER BY effective_at DESC, created_at DESC LIMIT 1;
