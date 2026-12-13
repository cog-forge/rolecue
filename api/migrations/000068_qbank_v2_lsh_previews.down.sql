DROP TABLE IF EXISTS public.bank_save_idempotency;
DROP TABLE IF EXISTS public.bank_save_previews;
DROP TRIGGER IF EXISTS reusable_questions_reset_minhash ON public.reusable_questions;
DROP FUNCTION IF EXISTS public.reusable_questions_reset_minhash();
DROP INDEX IF EXISTS public.reusable_questions_unsigned_idx;
DROP TABLE IF EXISTS public.reusable_question_lsh;
ALTER TABLE public.reusable_questions DROP COLUMN IF EXISTS minhash;
