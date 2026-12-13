DROP TRIGGER IF EXISTS reusable_questions_sync_labels ON public.reusable_questions;
DROP FUNCTION IF EXISTS public.reusable_questions_sync_labels();
DROP TABLE IF EXISTS public.reusable_question_labels;
DROP TABLE IF EXISTS public.bank_labels;
