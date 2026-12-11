ALTER TABLE public.interview_questions
    DROP CONSTRAINT interview_questions_follow_up_check,
    DROP COLUMN follow_up_cues,
    DROP COLUMN follow_up_asked_at,
    DROP COLUMN follow_up_text;
