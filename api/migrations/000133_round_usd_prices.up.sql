-- The move to USD converted VND prices to odd amounts ($0.74, $11.69). Prices people read are whole
-- dollars; PayOS still collects VND, converted from the price at checkout. Past transactions keep what was
-- actually paid.
UPDATE public.coin_packages
SET price = ((price + 99) / 100) * 100
WHERE currency = 'USD' AND price % 100 <> 0;

-- Converted salaries are rounded to the nearest 100. Amounts under 100 are left as they were typed.
ALTER TABLE public.job_postings DISABLE TRIGGER trg_job_postings_updated_at;

UPDATE public.job_postings
SET salary_min = CASE WHEN salary_min >= 100 THEN ((salary_min + 50) / 100) * 100 ELSE salary_min END,
    salary_max = CASE WHEN salary_max >= 100 THEN ((salary_max + 50) / 100) * 100 ELSE salary_max END
WHERE salary_currency = 'USD'
  AND ((salary_min >= 100 AND salary_min % 100 <> 0) OR (salary_max >= 100 AND salary_max % 100 <> 0));

ALTER TABLE public.job_postings ENABLE TRIGGER trg_job_postings_updated_at;
