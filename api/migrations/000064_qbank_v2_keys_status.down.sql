DROP TRIGGER IF EXISTS reusable_questions_archive_state ON public.reusable_questions;
DROP TRIGGER IF EXISTS reusable_questions_assign_number ON public.reusable_questions;
DROP FUNCTION IF EXISTS public.reusable_questions_archive_state();
DROP FUNCTION IF EXISTS public.reusable_questions_assign_number();
DROP INDEX IF EXISTS public.reusable_questions_owner_number_key;
ALTER TABLE public.reusable_questions
    DROP COLUMN IF EXISTS private_notes, DROP COLUMN IF EXISTS red_flags, DROP COLUMN IF EXISTS follow_up_probes,
    DROP COLUMN IF EXISTS answer_time_seconds, DROP COLUMN IF EXISTS archive_note, DROP COLUMN IF EXISTS archive_reason,
    DROP COLUMN IF EXISTS archived_by, DROP COLUMN IF EXISTS archived_at, DROP COLUMN IF EXISTS number;
DROP TABLE IF EXISTS public.reusable_question_counters;
