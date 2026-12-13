-- Longer answers may already exist, so the old limit is not put back on stored rows: the constraint is re-added
-- as NOT VALID, which checks only new and changed rows.
ALTER TABLE public.reusable_questions
    ADD CONSTRAINT reusable_questions_expected_answer_check
    CHECK (expected_answer IS NULL OR char_length(expected_answer) <= 1000) NOT VALID;
