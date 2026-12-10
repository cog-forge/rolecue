ALTER TABLE public.user_configs
    DROP COLUMN IF EXISTS feature_flags,
    DROP COLUMN IF EXISTS plan_tier;
