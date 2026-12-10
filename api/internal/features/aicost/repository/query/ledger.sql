-- The AI usage ledger (KAN-396).

-- name: InsertCall :exec
INSERT INTO public.ai_usage_calls (id, operation_id, task, interview_id, provider, model, region, status, sent_at)
VALUES (@id, @operation_id, @task, @interview_id, @provider, @model, @region, 'sent', @sent_at)
ON CONFLICT (id) DO NOTHING;

-- Closes a call once: a second completion finds it no longer 'sent' and changes nothing.
-- name: CloseCall :execrows
UPDATE public.ai_usage_calls
SET status = @status, reason = @reason, provider_request_id = @provider_request_id, finished_at = @finished_at
WHERE id = @id AND status = 'sent';

-- One meter priced with the rate in force when the call was sent; the newest entry wins on equal dates. The
-- meter's own rate is preferred over the fallback listed in meters, and no rate leaves the cost NULL.
-- name: InsertPricedMeter :exec
WITH rate AS (
    SELECT id, usd, unit_size FROM public.ai_price_rates
    WHERE provider = @rate_provider AND model = @rate_model
      AND meter = ANY(@meters::text[]) AND effective_from <= @sent_at
    ORDER BY (meter = @meter::text) DESC, effective_from DESC, created_at DESC
    LIMIT 1
)
INSERT INTO public.ai_usage_meters (call_id, line, meter, rate_provider, rate_model, quantity, rate_id, cost_usd)
SELECT @call_id, @line, @meter::text, @rate_provider, @rate_model, (@thousandths::bigint)::numeric / 1000,
       rate.id, (@thousandths::bigint)::numeric / 1000 * rate.usd / rate.unit_size
FROM (SELECT 1) AS one LEFT JOIN rate ON true;

-- A refused call costs nothing; a billed one costs the sum of its meters unless any has no rate; the rest is
-- unknown.
-- name: SetCallCost :exec
UPDATE public.ai_usage_calls c
SET cost_usd = CASE c.status
    WHEN 'failed' THEN 0
    WHEN 'succeeded' THEN (
        SELECT CASE WHEN count(*) FILTER (WHERE m.cost_usd IS NULL) > 0 THEN NULL ELSE COALESCE(sum(m.cost_usd), 0) END
        FROM public.ai_usage_meters m WHERE m.call_id = c.id)
    END
WHERE c.id = @id;

-- name: SetCallRef :exec
UPDATE public.ai_usage_calls SET ref = @ref WHERE id = @id AND status = 'sent';

-- name: FindCallByRef :one
SELECT id, operation_id, task, interview_id, provider, model, region, ref, sent_at
FROM public.ai_usage_calls WHERE ref = @ref;
