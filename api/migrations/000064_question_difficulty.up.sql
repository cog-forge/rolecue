-- KAN-412 (spec/SPEC-KAN-391-interview-policy.md): every core question has a difficulty step, the same three
-- values as reusable_questions.difficulty. KAN-394 swaps a planned question for a variant found by metric and
-- difficulty, so a bank needs questions at several steps per metric. Existing rows, and any writer that does
-- not name a step, get medium: the step a question without one counts as in the policy.
ALTER TABLE public.core_questions
    ADD COLUMN difficulty text NOT NULL DEFAULT 'medium',
    ADD CONSTRAINT core_questions_difficulty_chk CHECK (difficulty IN ('easy', 'medium', 'hard'));
