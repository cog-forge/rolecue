DROP TABLE IF EXISTS public.bank_save_idempotency;
DROP TABLE IF EXISTS public.bank_save_previews;
DROP TRIGGER IF EXISTS reusable_questions_enqueue_signature ON public.reusable_questions;
DROP FUNCTION IF EXISTS public.reusable_questions_enqueue_signature();
DROP TABLE IF EXISTS public.reusable_question_sign_queue;
DROP TABLE IF EXISTS public.reusable_question_signatures;
