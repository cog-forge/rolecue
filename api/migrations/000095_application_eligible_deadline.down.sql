BEGIN;
SET lock_timeout = '5s';

ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_eligible_deadline_check;

COMMIT;
