-- Coin prices are kept and shown in USD (cents). PayOS only collects VND, so a checkout converts at
-- the rate of that moment and keeps both amounts: expected_vnd is what PayOS asked for, price_usd_cents
-- is what the buyer was shown. Existing rows are converted once, at the newest exchange rate.
ALTER TABLE public.transactions ADD COLUMN price_usd_cents bigint;

DO $$
DECLARE
    rate numeric;
BEGIN
    SELECT vnd_per_usd INTO rate FROM public.ai_fx_rates ORDER BY effective_at DESC LIMIT 1;
    IF rate IS NULL AND (EXISTS (SELECT 1 FROM public.coin_packages WHERE currency = 'VND')
        OR EXISTS (SELECT 1 FROM public.transactions WHERE expected_vnd IS NOT NULL)) THEN
        RAISE EXCEPTION 'add a VND per USD exchange rate (ai_fx_rates) before converting wallet prices to USD';
    END IF;

    UPDATE public.transactions
    SET price_usd_cents = round(expected_vnd * 100 / rate)
    WHERE expected_vnd IS NOT NULL;

    UPDATE public.coin_packages
    SET price = greatest(1, round(price * 100 / rate))::integer, currency = 'USD'
    WHERE currency = 'VND';
END $$;

-- Top-ups are recorded in USD too. The original VND amount stays in expected_vnd.
UPDATE public.transactions
SET currency = 'USD',
    description = regexp_replace(description, '\([0-9]+\s*VND\)\s*$',
        '($' || to_char(price_usd_cents / 100.0, 'FM999999990.00') || ')')
WHERE currency = 'VND' AND price_usd_cents IS NOT NULL;
