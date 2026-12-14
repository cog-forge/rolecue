DROP TRIGGER IF EXISTS reusable_questions_clarification_history ON public.reusable_questions;
DROP FUNCTION IF EXISTS public.reusable_questions_clarification_history();
ALTER TABLE public.business_settings
    DROP COLUMN clarifications_per_session,
    DROP COLUMN clarifications_per_question;
DROP TABLE IF EXISTS public.interview_clarifications;
ALTER TABLE public.core_questions DROP COLUMN clarification;
ALTER TABLE public.reusable_questions DROP COLUMN clarification;
