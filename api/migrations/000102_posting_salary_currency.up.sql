-- The currency of a posting's salary range. Amounts were stored without one: the form suggested "e.g. 2000"
-- while the job board filtered from 10,000,000. Existing postings become VND, the currency the board assumed;
-- one with a salary under 1,000,000 was probably meant in USD and has to be corrected by hand.
-- Amounts are never converted: filters and sorting compare postings of one currency.
BEGIN;

ALTER TABLE public.job_postings
    ADD COLUMN salary_currency text NOT NULL DEFAULT 'VND',
    ADD CONSTRAINT job_postings_salary_currency_chk CHECK (salary_currency IN ('USD', 'VND'));

COMMIT;
