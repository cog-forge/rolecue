-- When the Candidate was reminded that the interview deadline is near. Set by the reminder job in the same
-- statement that selects the Application, so each Application is reminded at most once even when the job
-- overlaps itself or runs on several instances. NULL means not reminded.
BEGIN;

ALTER TABLE public.applications ADD COLUMN interview_reminder_sent_at timestamptz;

COMMIT;
