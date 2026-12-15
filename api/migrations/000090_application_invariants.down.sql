BEGIN;

DROP INDEX IF EXISTS public.applications_interview_deadline_waiting_idx;
ALTER TABLE public.job_postings DROP CONSTRAINT IF EXISTS job_postings_interview_slot_range_check;

COMMIT;
