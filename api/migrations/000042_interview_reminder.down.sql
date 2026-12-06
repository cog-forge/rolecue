BEGIN;

ALTER TABLE public.applications DROP COLUMN interview_reminder_sent_at;

COMMIT;
