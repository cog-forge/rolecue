-- The early stop of a recruitment interview is set per job posting by its Recruiter. It replaces the
-- INTERVIEW_EARLY_STOP_RUN environment variable; practice interviews keep the built-in run of 3.
--
--   early_stop_run  how many weak or off-focus core questions in a row end the interview as stopped_early.
--                   NULL uses the default (3), -1 turns the early stop off for this posting. The upper bound
--                   is the posting's core question count, checked when the posting is submitted for review:
--                   the bank can still change before that. 100 is the largest a bank can be.
--
-- The Admin's adaptive_interview switch still turns the early stop off for every interview.
BEGIN;

ALTER TABLE public.job_postings
    ADD COLUMN early_stop_run integer,
    ADD CONSTRAINT job_postings_early_stop_run_chk
        CHECK (early_stop_run IS NULL OR early_stop_run = -1 OR early_stop_run BETWEEN 1 AND 100);

COMMIT;
