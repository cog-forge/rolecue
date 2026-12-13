-- KAN-394 (spec/SPEC-KAN-394-adaptive-questions.md): a core position may be filled by an easier or harder
-- variant of its planned question. core_question_id keeps meaning "the question asked", so grading, Roadmap,
-- coverage and the report keep joining through it. These columns keep what was planned and why it changed.

-- The question the sampler planned for the position, written when the session starts. NULL on rows that
-- predate this migration means "the same as core_question_id": nothing was ever swapped on them.
ALTER TABLE public.interview_questions
    ADD COLUMN planned_core_question_id uuid REFERENCES public.core_questions(id);
CREATE INDEX interview_questions_planned_core_question_id_idx
    ON public.interview_questions(planned_core_question_id);

-- The decision for a position, written once when the previous core question ended. difficulty_step is the
-- session's step after the decision, not the difficulty of the asked question: with no variant the step can be
-- easy while a medium question is asked. NULL in both columns means no decision was made (position 1, a session
-- with the Admin switch off, or a position never reached).
ALTER TABLE public.interview_questions
    ADD COLUMN difficulty_step text,
    ADD COLUMN choice_reason text,
    ADD CONSTRAINT interview_questions_difficulty_step_chk
        CHECK (difficulty_step IS NULL OR difficulty_step IN ('easy', 'medium', 'hard')),
    ADD CONSTRAINT interview_questions_choice_reason_chk
        CHECK (choice_reason IS NULL OR choice_reason IN ('harder', 'easier', 'hold', 'no_variant', 'no_label')),
    ADD CONSTRAINT interview_questions_choice_pair_chk
        CHECK ((difficulty_step IS NULL) = (choice_reason IS NULL));
