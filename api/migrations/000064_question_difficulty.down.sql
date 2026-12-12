ALTER TABLE public.core_questions
    DROP CONSTRAINT core_questions_difficulty_chk,
    DROP COLUMN difficulty;
