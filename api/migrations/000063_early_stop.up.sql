-- KAN-392 (spec/SPEC-KAN-391-interview-policy.md): a steering signal per core question, and the early stop it
-- drives. The signal only picks what happens next; it never feeds the score.

-- The steering signal of a core question, taken when the question ends, and where it came from: the signal
-- model, or a confirmed skip (always weak). NULL is "no signal": the model failed, timed out or was never
-- asked. A NULL breaks a run of weak answers, so a system failure never moves a Candidate toward a stop.
ALTER TABLE public.interview_questions
    ADD COLUMN signal text,
    ADD COLUMN signal_source text,
    ADD CONSTRAINT interview_questions_signal_chk
        CHECK (signal IS NULL OR signal IN ('strong', 'adequate', 'weak', 'off_focus')),
    ADD CONSTRAINT interview_questions_signal_source_chk
        CHECK ((signal IS NULL) = (signal_source IS NULL) AND (signal_source IS NULL OR signal_source IN ('model', 'skip')));

-- Three weak or off-focus core questions in a row end the session as stopped_early.
ALTER TABLE public.interviews DROP CONSTRAINT interviews_end_reason_check;
ALTER TABLE public.interviews
    ADD CONSTRAINT interviews_end_reason_check
        CHECK (end_reason IS NULL OR end_reason IN ('completed', 'left', 'abandoned', 'timed_out', 'stopped_early'));

-- The Admin's kill switch for the early stop (on by default). Follow-ups can no longer be turned off: the
-- follow-up is a core part of the interview. Settings rows are append-only history, so the new bound is NOT
-- VALID: it holds for every new save, and an old row with 0 is read as 1 by the API.
ALTER TABLE public.business_settings
    ADD COLUMN adaptive_interview boolean NOT NULL DEFAULT true,
    DROP CONSTRAINT business_settings_follow_up_check;
ALTER TABLE public.business_settings
    ADD CONSTRAINT business_settings_follow_up_check CHECK (follow_ups_per_question BETWEEN 1 AND 3) NOT VALID;
