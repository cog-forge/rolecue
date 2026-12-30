-- Convert legacy VND job posting salaries to whole USD using the newest ai_fx_rates row,
-- then constrain salary_currency to 'USD'.
BEGIN;

DO $$
DECLARE
    v_rate numeric(12, 4);
    v_has_vnd boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.job_postings WHERE salary_currency = 'VND'
    ) INTO v_has_vnd;

    IF v_has_vnd THEN
        SELECT vnd_per_usd INTO v_rate
        FROM public.ai_fx_rates
        ORDER BY effective_at DESC, created_at DESC
        LIMIT 1;

        IF v_rate IS NULL OR v_rate <= 0 THEN
            RAISE EXCEPTION 'Cannot convert VND job_postings salaries to USD: no positive exchange rate found in ai_fx_rates';
        END IF;

        ALTER TABLE public.job_postings DISABLE TRIGGER trg_job_postings_updated_at;

        UPDATE public.job_postings
        SET
            salary_min = CASE
                WHEN salary_min IS NULL THEN NULL
                ELSE ROUND(salary_min::numeric / v_rate)::integer
            END,
            salary_max = CASE
                WHEN salary_max IS NULL THEN NULL
                WHEN salary_min IS NULL THEN ROUND(salary_max::numeric / v_rate)::integer
                ELSE GREATEST(
                    ROUND(salary_min::numeric / v_rate)::integer,
                    ROUND(salary_max::numeric / v_rate)::integer
                )
            END,
            salary_currency = 'USD'
        WHERE salary_currency = 'VND';

        ALTER TABLE public.job_postings ENABLE TRIGGER trg_job_postings_updated_at;
    END IF;
END $$;

ALTER TABLE public.job_postings
    ALTER COLUMN salary_currency SET DEFAULT 'USD',
    DROP CONSTRAINT IF EXISTS job_postings_salary_currency_chk,
    ADD CONSTRAINT job_postings_salary_currency_chk CHECK (salary_currency = 'USD');

COMMIT;
