ALTER TABLE public.business_settings DROP CONSTRAINT business_settings_follow_up_check;
ALTER TABLE public.business_settings
    ADD CONSTRAINT business_settings_follow_up_check CHECK (follow_ups_per_question BETWEEN 0 AND 3),
    DROP COLUMN adaptive_interview;

UPDATE public.interviews SET end_reason = 'left' WHERE end_reason = 'stopped_early';
ALTER TABLE public.interviews DROP CONSTRAINT interviews_end_reason_check;
ALTER TABLE public.interviews
    ADD CONSTRAINT interviews_end_reason_check
        CHECK (end_reason IS NULL OR end_reason IN ('completed', 'left', 'abandoned', 'timed_out'));

ALTER TABLE public.interview_questions
    DROP CONSTRAINT interview_questions_signal_source_chk,
    DROP CONSTRAINT interview_questions_signal_chk,
    DROP COLUMN signal_source,
    DROP COLUMN signal;
