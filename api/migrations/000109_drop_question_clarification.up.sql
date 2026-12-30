-- The recruiter-written "Clarify for candidates" explanation is gone: recruitment no longer offers Explain, and
-- practice has the model rephrase the question (interview_clarifications and its caps stay).
DROP TRIGGER IF EXISTS reusable_questions_clarification_history ON public.reusable_questions;
DROP FUNCTION IF EXISTS public.reusable_questions_clarification_history();
ALTER TABLE public.reusable_questions DROP COLUMN IF EXISTS clarification;
ALTER TABLE public.core_questions DROP COLUMN IF EXISTS clarification;
