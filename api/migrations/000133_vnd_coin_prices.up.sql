-- Coin packages are sold in VND, so VND is the stored price. Migration 000131 had converted it to USD
-- cents, which made PayOS collect a converted, moving amount. Convert back at the same rate and round to
-- the nearest 1,000 VND, which restores the original prices. USD is now only a display conversion.
DO $$
DECLARE
    rate numeric;
BEGIN
    SELECT vnd_per_usd INTO rate FROM public.ai_fx_rates ORDER BY effective_at DESC LIMIT 1;
    IF rate IS NULL AND EXISTS (SELECT 1 FROM public.coin_packages WHERE currency = 'USD') THEN
        RAISE EXCEPTION 'add a VND per USD exchange rate (ai_fx_rates) before converting coin prices to VND';
    END IF;

    UPDATE public.coin_packages
    SET price = greatest(1, round(price * rate / 100 / 1000))::integer * 1000, currency = 'VND'
    WHERE currency = 'USD';
END $$;

-- Converted salaries are rounded to the nearest 100. Amounts under 100 are left as they were typed.
ALTER TABLE public.job_postings DISABLE TRIGGER trg_job_postings_updated_at;

UPDATE public.job_postings
SET salary_min = CASE WHEN salary_min >= 100 THEN ((salary_min + 50) / 100) * 100 ELSE salary_min END,
    salary_max = CASE WHEN salary_max >= 100 THEN ((salary_max + 50) / 100) * 100 ELSE salary_max END
WHERE salary_currency = 'USD'
  AND ((salary_min >= 100 AND salary_min % 100 <> 0) OR (salary_max >= 100 AND salary_max % 100 <> 0));

ALTER TABLE public.job_postings ENABLE TRIGGER trg_job_postings_updated_at;
