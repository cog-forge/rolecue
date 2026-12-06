BEGIN;

ALTER TABLE public.job_postings
    DROP CONSTRAINT IF EXISTS job_postings_interview_slot_price_check,
    DROP COLUMN IF EXISTS interview_slot_price;

DROP TABLE IF EXISTS public.business_settings;

COMMIT;
