-- Prices go back to VND at the newest rate, so they may differ from the original amounts by rounding.
UPDATE public.coin_packages
SET price = greatest(1, round(price * (SELECT vnd_per_usd FROM public.ai_fx_rates ORDER BY effective_at DESC LIMIT 1) / 100))::integer,
    currency = 'VND'
WHERE currency = 'USD';

ALTER TABLE public.transactions DROP COLUMN IF EXISTS price_usd_cents;
