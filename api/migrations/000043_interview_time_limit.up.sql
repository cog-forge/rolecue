-- Interview time limit: a recruitment session whose posting's interview_duration is used up ends by itself
-- with reason timed_out. The limit reuses job_postings.interview_duration (no new column); the clock starts at
-- the first question the interviewer delivered (min interview_questions.asked_at).
BEGIN;

ALTER TABLE public.interviews DROP CONSTRAINT interviews_end_reason_check;
ALTER TABLE public.interviews
    ADD CONSTRAINT interviews_end_reason_check
        CHECK (end_reason IS NULL OR end_reason IN ('completed', 'left', 'abandoned', 'timed_out'));

COMMENT ON COLUMN public.job_postings.interview_duration IS
    'Interview time limit in minutes (1-120). A recruitment interview ends by itself once this much time has passed since its first question; an answer in progress may finish. NULL means no limit.';

COMMIT;
