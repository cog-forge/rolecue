BEGIN;

DROP TABLE IF EXISTS public.posting_moderation_decisions;
DROP TABLE IF EXISTS public.posting_ai_reviews;

ALTER TABLE public.job_postings
    DROP CONSTRAINT IF EXISTS job_postings_policy_accepted_chk,
    DROP COLUMN IF EXISTS reject_rule_ids,
    DROP COLUMN IF EXISTS policy_accepted_version,
    DROP COLUMN IF EXISTS policy_accepted_at;

COMMIT;
