BEGIN;

ALTER TABLE public.job_postings
    ALTER COLUMN salary_currency SET DEFAULT 'VND',
    DROP CONSTRAINT IF EXISTS job_postings_salary_currency_chk,
    ADD CONSTRAINT job_postings_salary_currency_chk CHECK (salary_currency IN ('USD', 'VND'));

COMMIT;
