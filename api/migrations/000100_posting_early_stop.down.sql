BEGIN;

ALTER TABLE public.job_postings DROP COLUMN early_stop_run;

COMMIT;
