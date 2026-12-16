BEGIN;

-- Defence in depth for the Interview Slot cap. The service enforces 1..10000 (application domain), and
-- NOT VALID enforces it for new and updated rows without failing a deployment that holds a legacy row.
ALTER TABLE public.job_postings
    ADD CONSTRAINT job_postings_interview_slot_range_check
    CHECK (interview_slot IS NULL OR interview_slot BETWEEN 1 AND 10000) NOT VALID;

-- The expiry pass and the interview reminder job look for Applications waiting for their interview whose
-- deadline is near or past; this index keeps that lookup off a full scan of applications.
CREATE INDEX IF NOT EXISTS applications_interview_deadline_waiting_idx
    ON public.applications (interview_deadline)
    WHERE status = 'interview_eligible';

COMMIT;
