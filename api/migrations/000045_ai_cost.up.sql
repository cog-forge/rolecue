BEGIN;

-- The AI cost ledger (KAN-396): one row per billable provider call, the versioned prices that turn its
-- quantities into USD, and the Admin's threshold, alerts, exchange rates, quotas and reconciliations. It holds
-- metadata only, never prompts, transcripts or media. Interview IDs carry no foreign key: erasing an interview
-- must not erase what it cost.
CREATE TABLE public.ai_usage_calls (
    id uuid PRIMARY KEY,
    operation_id uuid NOT NULL,
    task text NOT NULL,
    interview_id uuid,
    provider text NOT NULL,
    model text NOT NULL,
    region text NOT NULL DEFAULT '',
    status text NOT NULL CHECK (status IN ('sent', 'succeeded', 'failed', 'unknown', 'missing_usage')),
    reason text NOT NULL DEFAULT '',
    provider_request_id text NOT NULL DEFAULT '',
    ref text UNIQUE,
    sent_at timestamptz NOT NULL,
    finished_at timestamptz,
    cost_usd numeric(20, 10)
);
CREATE INDEX ai_usage_calls_sent_idx ON public.ai_usage_calls (sent_at);
CREATE INDEX ai_usage_calls_interview_idx ON public.ai_usage_calls (interview_id);

CREATE TABLE public.ai_usage_meters (
    call_id uuid NOT NULL REFERENCES public.ai_usage_calls (id) ON DELETE CASCADE,
    line smallint NOT NULL,
    meter text NOT NULL,
    rate_provider text NOT NULL,
    rate_model text NOT NULL,
    quantity numeric(20, 3) NOT NULL CHECK (quantity >= 0),
    rate_id uuid,
    cost_usd numeric(20, 10),
    PRIMARY KEY (call_id, line)
);

CREATE TABLE public.ai_price_rates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider text NOT NULL,
    model text NOT NULL,
    meter text NOT NULL,
    unit_size bigint NOT NULL CHECK (unit_size > 0),
    usd numeric(20, 10) NOT NULL CHECK (usd >= 0),
    effective_from timestamptz NOT NULL,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ai_price_rates_lookup_idx ON public.ai_price_rates (provider, model, meter, effective_from DESC, created_at DESC);

CREATE TABLE public.ai_fx_rates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vnd_per_usd numeric(12, 4) NOT NULL CHECK (vnd_per_usd > 0),
    effective_at timestamptz NOT NULL,
    source text NOT NULL,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ai_fx_rates_effective_idx ON public.ai_fx_rates (effective_at DESC, created_at DESC);

-- Append-only: the latest row is in force, a NULL amount turns alerts off.
CREATE TABLE public.ai_cost_thresholds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    usd numeric(20, 2) CHECK (usd > 0),
    updated_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.ai_cost_alerts (
    id uuid PRIMARY KEY,
    month date NOT NULL,
    threshold_usd numeric(20, 2) NOT NULL,
    total_usd numeric(20, 10) NOT NULL,
    incomplete boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    withdrawn_at timestamptz
);
-- One alert per month and threshold; one withdrawn by a recalculation may be raised again.
CREATE UNIQUE INDEX ai_cost_alerts_open_key ON public.ai_cost_alerts (month, threshold_usd) WHERE withdrawn_at IS NULL;

CREATE TABLE public.ai_reprice_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    from_at timestamptz NOT NULL,
    provider text,
    model text,
    rows_changed integer NOT NULL,
    total_before numeric(20, 10) NOT NULL,
    total_after numeric(20, 10) NOT NULL,
    run_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.ai_reconciliations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider text NOT NULL,
    resource text NOT NULL,
    period_start date NOT NULL,
    period_end date NOT NULL,
    amount numeric(20, 4) NOT NULL,
    currency text NOT NULL CHECK (currency IN ('USD', 'VND')),
    vnd_per_usd numeric(12, 4) CHECK (vnd_per_usd > 0),
    environment_only boolean NOT NULL,
    source text NOT NULL,
    difference_reason text NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ai_reconciliations_period_check CHECK (period_end >= period_start),
    CONSTRAINT ai_reconciliations_vnd_check CHECK (currency <> 'VND' OR vnd_per_usd IS NOT NULL)
);

CREATE TABLE public.ai_free_quotas (
    provider text NOT NULL,
    meter text NOT NULL,
    period text NOT NULL CHECK (period IN ('day', 'month')),
    limit_quantity numeric(20, 3) NOT NULL CHECK (limit_quantity > 0),
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (provider, meter, period)
);

-- Public list prices as of 2026-12-10, in USD per unit_size. The Admin adds newer versions on top.
INSERT INTO public.ai_price_rates (provider, model, meter, unit_size, usd, effective_from)
SELECT v.provider, v.model, v.meter, v.unit_size, v.usd, TIMESTAMPTZ '2026-01-01 00:00:00+00'
FROM (VALUES
    ('azure_foundry', 'gpt-5.4', 'input_tokens', 1000000, 2.50),
    ('azure_foundry', 'gpt-5.4', 'cached_input_tokens', 1000000, 0.25),
    ('azure_foundry', 'gpt-5.4', 'output_tokens', 1000000, 15.00),
    ('azure_foundry', 'gpt-5.4-mini', 'input_tokens', 1000000, 0.75),
    ('azure_foundry', 'gpt-5.4-mini', 'cached_input_tokens', 1000000, 0.075),
    ('azure_foundry', 'gpt-5.4-mini', 'output_tokens', 1000000, 4.50),
    ('azure_foundry', 'text-embedding-3-large', 'input_tokens', 1000000, 0.13),
    ('groq', 'openai/gpt-oss-120b', 'input_tokens', 1000000, 0.33),
    ('groq', 'openai/gpt-oss-120b', 'cached_input_tokens', 1000000, 0.17),
    ('groq', 'openai/gpt-oss-120b', 'output_tokens', 1000000, 0.71),
    ('groq', 'openai/gpt-oss-20b', 'input_tokens', 1000000, 0.17),
    ('groq', 'openai/gpt-oss-20b', 'cached_input_tokens', 1000000, 0.09),
    ('groq', 'openai/gpt-oss-20b', 'output_tokens', 1000000, 0.36),
    ('gemini', 'gemini-3.1-flash-lite', 'input_tokens', 1000000, 0.25),
    ('gemini', 'gemini-3.1-flash-lite', 'cached_input_tokens', 1000000, 0.025),
    ('gemini', 'gemini-3.1-flash-lite', 'output_tokens', 1000000, 1.50),
    ('cloudflare', '@cf/openai/gpt-oss-120b', 'input_tokens', 1000000, 0.35),
    ('cloudflare', '@cf/openai/gpt-oss-120b', 'output_tokens', 1000000, 0.75),
    ('cloudflare', '@cf/openai/gpt-oss-20b', 'input_tokens', 1000000, 0.20),
    ('cloudflare', '@cf/openai/gpt-oss-20b', 'output_tokens', 1000000, 0.30),
    ('clef', 'clef-flash', 'input_tokens', 1000000, 0.038),
    ('clef', 'clef', 'input_tokens', 1000000, 0.24),
    ('azure_speech', 'fast-transcription', 'audio_seconds', 3600, 0.36),
    ('azure_speech', 'neural', 'characters', 1000000, 15),
    ('azure_speech', 'neural-hd', 'characters', 1000000, 22),
    ('azure_content_understanding', 'video', 'video_seconds', 3600, 1.00),
    ('azure_content_understanding', 'video', 'contextualization_tokens', 1000000, 1.00)
) AS v (provider, model, meter, unit_size, usd);

-- Azure AI Speech free (F0) allowance per month: 5 audio hours and 500,000 characters.
INSERT INTO public.ai_free_quotas (provider, meter, period, limit_quantity) VALUES
    ('azure_speech', 'audio_seconds', 'month', 18000),
    ('azure_speech', 'characters', 'month', 500000);

COMMIT;
