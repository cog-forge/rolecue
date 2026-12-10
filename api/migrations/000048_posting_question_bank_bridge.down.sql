BEGIN;

DROP INDEX IF EXISTS public.idx_core_questions_jd_source_bank_unique;

ALTER TABLE public.core_questions
    DROP COLUMN IF EXISTS source_bank_question_id;

ALTER TABLE public.job_postings
    DROP COLUMN IF EXISTS review_withdrawn_at,
    DROP COLUMN IF EXISTS target_question_count;

COMMIT;
