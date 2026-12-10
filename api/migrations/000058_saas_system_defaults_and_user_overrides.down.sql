ALTER TABLE public.user_configs
    DROP COLUMN IF EXISTS daily_ai_actions_limit,
    DROP COLUMN IF EXISTS practice_price_coins,
    DROP COLUMN IF EXISTS interview_slot_price_coins,
    DROP COLUMN IF EXISTS max_active_job_postings;

ALTER TABLE public.business_settings
    DROP COLUMN IF EXISTS daily_ai_actions_limit,
    DROP COLUMN IF EXISTS max_active_job_postings,
    DROP COLUMN IF EXISTS reusable_question_bank_limit;
