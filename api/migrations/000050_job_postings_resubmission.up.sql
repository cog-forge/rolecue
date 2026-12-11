-- Track how many times a posting was submitted for moderation and preserve the most recent
-- rejection reason across resubmissions so Admins (and the AI Review Assistant) can distinguish
-- first-time submissions from resubmissions and verify whether prior concerns were fixed.
ALTER TABLE public.job_postings
    ADD COLUMN IF NOT EXISTS submission_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_reject_reason text NULL;

UPDATE public.job_postings
SET submission_count = 1
WHERE submission_count = 0
  AND (review_submitted = true OR status IN ('open', 'intake_closed', 'closed', 'rejected'));

UPDATE public.job_postings
SET last_reject_reason = reject_reason
WHERE last_reject_reason IS NULL AND reject_reason IS NOT NULL;
