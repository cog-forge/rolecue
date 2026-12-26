BEGIN;

ALTER TABLE public.job_postings
    DROP CONSTRAINT IF EXISTS job_postings_salary_currency_chk,
    DROP COLUMN IF EXISTS salary_currency;

COMMIT;
