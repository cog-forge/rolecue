DROP TABLE IF EXISTS public.bank_saved_filters;
DROP INDEX IF EXISTS public.idx_rq_custom_fields;
ALTER TABLE public.reusable_questions DROP COLUMN IF EXISTS custom_fields;
DROP TABLE IF EXISTS public.bank_field_definitions;
