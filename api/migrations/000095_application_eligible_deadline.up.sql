BEGIN;
SET lock_timeout = '5s';

-- CV approval always sets the 24-hour deadline with the status; an eligible Application without one would
-- never expire and would block the final decision. NOT VALID enforces it for new and updated rows without
-- failing a deployment that holds a legacy row.
ALTER TABLE public.applications
    ADD CONSTRAINT applications_eligible_deadline_check
    CHECK (status <> 'interview_eligible' OR interview_deadline IS NOT NULL) NOT VALID;

COMMIT;
