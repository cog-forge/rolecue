-- Extend versioned system-wide business_settings with SaaS quota defaults
-- and extend per-user user_configs with nullable overrides (NULL = inherit system default).

ALTER TABLE public.business_settings
    ADD COLUMN IF NOT EXISTS reusable_question_bank_limit INTEGER NOT NULL DEFAULT 100
        CHECK (reusable_question_bank_limit >= 1 AND reusable_question_bank_limit <= 50000),
    ADD COLUMN IF NOT EXISTS max_active_job_postings INTEGER NOT NULL DEFAULT 20
        CHECK (max_active_job_postings >= 1 AND max_active_job_postings <= 1000),
    ADD COLUMN IF NOT EXISTS daily_ai_actions_limit INTEGER NOT NULL DEFAULT 100
        CHECK (daily_ai_actions_limit >= 1 AND daily_ai_actions_limit <= 10000);

ALTER TABLE public.user_configs
    ADD COLUMN IF NOT EXISTS max_active_job_postings INTEGER NULL
        CHECK (max_active_job_postings IS NULL OR (max_active_job_postings >= 1 AND max_active_job_postings <= 1000)),
    ADD COLUMN IF NOT EXISTS interview_slot_price_coins INTEGER NULL
        CHECK (interview_slot_price_coins IS NULL OR (interview_slot_price_coins >= 1 AND interview_slot_price_coins <= 1000)),
    ADD COLUMN IF NOT EXISTS practice_price_coins INTEGER NULL
        CHECK (practice_price_coins IS NULL OR (practice_price_coins >= 0 AND practice_price_coins <= 1000)),
    ADD COLUMN IF NOT EXISTS daily_ai_actions_limit INTEGER NULL
        CHECK (daily_ai_actions_limit IS NULL OR (daily_ai_actions_limit >= 1 AND daily_ai_actions_limit <= 10000));
