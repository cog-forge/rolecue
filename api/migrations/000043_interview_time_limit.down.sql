BEGIN;

-- The old CHECK has no timed_out: a session that ran out of time reads as left after the rollback (it was
-- ended early, with what was answered evaluated).
UPDATE public.interviews SET end_reason = 'left' WHERE end_reason = 'timed_out';
ALTER TABLE public.interviews DROP CONSTRAINT interviews_end_reason_check;
ALTER TABLE public.interviews
    ADD CONSTRAINT interviews_end_reason_check
        CHECK (end_reason IS NULL OR end_reason IN ('completed', 'left', 'abandoned'));

COMMENT ON COLUMN public.job_postings.interview_duration IS NULL;

COMMIT;
