DROP INDEX IF EXISTS idx_reusable_questions_owner_type;

ALTER TABLE reusable_questions
    DROP CONSTRAINT IF EXISTS reusable_questions_question_type_check;

ALTER TABLE reusable_questions
    DROP COLUMN IF EXISTS question_type;
