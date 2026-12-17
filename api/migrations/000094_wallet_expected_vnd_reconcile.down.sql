SET lock_timeout = '5s';

BEGIN;

DROP INDEX IF EXISTS public.transactions_pending_deposit_idx;

ALTER TABLE public.transactions
    DROP COLUMN IF EXISTS expected_vnd,
    DROP COLUMN IF EXISTS reconcile_checked_at;

COMMIT;
