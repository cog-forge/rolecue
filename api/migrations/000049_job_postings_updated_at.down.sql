DROP INDEX IF EXISTS public.job_postings_recruiter_updated_idx;
DROP TRIGGER IF EXISTS trg_core_questions_touch_job_posting ON public.core_questions;
DROP FUNCTION IF EXISTS public.touch_job_posting_on_core_question_change();
DROP TRIGGER IF EXISTS trg_job_postings_updated_at ON public.job_postings;
DROP FUNCTION IF EXISTS public.touch_job_posting_updated_at();
ALTER TABLE public.job_postings DROP COLUMN IF EXISTS updated_at;
