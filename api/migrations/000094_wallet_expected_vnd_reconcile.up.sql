SET lock_timeout = '5s';

BEGIN;

-- The VND a PayOS order asks for. It used to live only inside the description text, which every admin
-- finance query parsed with a regular expression.
ALTER TABLE public.transactions
    ADD COLUMN expected_vnd bigint,
    -- When the reconcile job last asked PayOS about a pending order, so one stuck order cannot starve the rest.
    ADD COLUMN reconcile_checked_at timestamptz;

-- Backfill from the description the checkout wrote. A top-up whose text carries no price takes the price of
-- the package with the same name, else with the same coin amount. The coin amount is never read as VND.
UPDATE public.transactions t
SET expected_vnd = COALESCE(
    substring(t.description from '\(([0-9]{1,15})\s*VND\)')::bigint,
    (SELECT cp.price::bigint
     FROM public.coin_packages cp
     WHERE cp.name = btrim(regexp_replace(COALESCE(t.description, ''), '^Deposit:\s*', ''))
        OR cp.amount = t.amount
     ORDER BY CASE WHEN cp.name = btrim(regexp_replace(COALESCE(t.description, ''), '^Deposit:\s*', '')) THEN 0 ELSE 1 END,
              cp.price
     LIMIT 1))
WHERE t.payos_order_code IS NOT NULL AND t.payos_order_code <> '';

CREATE INDEX transactions_pending_deposit_idx
    ON public.transactions (reconcile_checked_at NULLS FIRST, created_at)
    WHERE status = 'pending' AND payos_order_code IS NOT NULL;

COMMIT;
