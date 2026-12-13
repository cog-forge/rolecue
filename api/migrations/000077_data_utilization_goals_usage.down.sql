BEGIN;

DROP INDEX IF EXISTS public.idx_interviews_profile_eval;
DROP INDEX IF EXISTS public.idx_ai_usage_calls_actor_sent;
DROP INDEX IF EXISTS public.idx_ai_usage_calls_billed_sent;

ALTER TABLE public.ai_usage_calls
    DROP COLUMN IF EXISTS billed_user_id,
    DROP COLUMN IF EXISTS actor_user_id;

DROP TABLE IF EXISTS public.recruiter_goals;
DROP TABLE IF EXISTS public.candidate_goals;

ALTER TABLE public.answer_drafts
    DROP COLUMN IF EXISTS was_held,
    DROP COLUMN IF EXISTS client_thinking_ms,
    DROP COLUMN IF EXISTS append_count,
    DROP COLUMN IF EXISTS replace_count;

DROP TABLE IF EXISTS public.turn_telemetry;

COMMIT;
