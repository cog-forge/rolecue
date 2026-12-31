-- Salary rounding is not undone.
UPDATE public.coin_packages
SET price = greatest(1, round(price * 100 / (SELECT vnd_per_usd FROM public.ai_fx_rates ORDER BY effective_at DESC LIMIT 1)))::integer,
    currency = 'USD'
WHERE currency = 'VND';
