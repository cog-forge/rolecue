ALTER TABLE public.job_postings
    DROP COLUMN IF EXISTS last_reject_reason,
    DROP COLUMN IF EXISTS submission_count;
