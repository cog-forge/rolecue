ALTER TABLE public.interview_questions
    ADD COLUMN follow_up_text text,
    ADD COLUMN follow_up_asked_at timestamptz,
    ADD COLUMN follow_up_cues jsonb,
    ADD CONSTRAINT interview_questions_follow_up_check
        CHECK ((follow_up_text IS NULL) = (follow_up_asked_at IS NULL)
               AND (follow_up_cues IS NULL OR follow_up_text IS NOT NULL));
