-- The currency of a posting's salary range. Amounts were stored without one: the form suggested "e.g. 2000", the
-- job board first filtered from 10,000,000 and later showed every amount in US dollars. Nobody is paid less than
-- 1,000,000 VND, so an existing posting below that is in USD. The others become VND, and so does a posting without a
-- salary, whose currency is not shown.
-- Amounts are never converted: filters and sorting compare postings of one currency.
BEGIN;

ALTER TABLE public.job_postings
    ADD COLUMN salary_currency text NOT NULL DEFAULT 'VND',
    ADD CONSTRAINT job_postings_salary_currency_chk CHECK (salary_currency IN ('USD', 'VND'));

-- Lists are sorted by updated_at, and nobody edited these postings, so their time stays as it was.
ALTER TABLE public.job_postings DISABLE TRIGGER trg_job_postings_updated_at;
UPDATE public.job_postings
SET salary_currency = 'USD'
WHERE COALESCE(salary_max, salary_min) < 1000000;
ALTER TABLE public.job_postings ENABLE TRIGGER trg_job_postings_updated_at;

COMMIT;
