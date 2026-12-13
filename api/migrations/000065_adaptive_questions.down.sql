ALTER TABLE public.interview_questions
    DROP CONSTRAINT interview_questions_choice_pair_chk,
    DROP CONSTRAINT interview_questions_choice_reason_chk,
    DROP CONSTRAINT interview_questions_difficulty_step_chk,
    DROP COLUMN choice_reason,
    DROP COLUMN difficulty_step;
DROP INDEX public.interview_questions_planned_core_question_id_idx;
ALTER TABLE public.interview_questions DROP COLUMN planned_core_question_id;
