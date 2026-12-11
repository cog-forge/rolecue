-- Add SaaS plan tier and extensible per-user feature flags JSONB to user_configs.

ALTER TABLE public.user_configs
    ADD COLUMN IF NOT EXISTS plan_tier TEXT NULL
        CHECK (plan_tier IS NULL OR plan_tier IN ('starter', 'growth', 'enterprise', 'scholarship', 'vip')),
    ADD COLUMN IF NOT EXISTS feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb;
