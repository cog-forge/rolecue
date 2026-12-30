-- name: GetWalletByUserID :one
SELECT id, user_id, balance
FROM public.wallets
WHERE user_id = @user_id;

-- name: CreateWallet :one
INSERT INTO public.wallets (user_id, balance)
VALUES (@user_id, 0)
ON CONFLICT (user_id) DO UPDATE SET balance = wallets.balance
RETURNING id, user_id, balance;

-- name: InsertTransaction :one
INSERT INTO public.transactions ("from", "to", amount, currency, description, status, payos_order_code, expected_vnd, price_usd_cents)
VALUES (@tx_from, @tx_to, @amount, @currency, @description, @status, @payos_order_code, sqlc.narg(expected_vnd), sqlc.narg(price_usd_cents))
RETURNING id, "from", "to", amount, currency, description, status, payos_order_code, created_at;

-- name: GetTransactionByID :one
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE id = @id;

-- name: GetTransactionByPayOSOrderCode :one
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE payos_order_code = @payos_order_code;

-- name: GetTransactionByPayOSOrderCodeForUpdate :one
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at, expected_vnd
FROM public.transactions
WHERE payos_order_code = @payos_order_code
FOR UPDATE;

-- An order written without expected_vnd (by an API instance older than migration 000093) gets it here.
-- name: UpdateTransactionStatus :one
UPDATE public.transactions
SET status = @status,
    expected_vnd = COALESCE(expected_vnd,
        CASE WHEN payos_order_code IS NOT NULL THEN substring(description from '\(([0-9]{1,15}) VND\)')::bigint END)
WHERE id = @id
RETURNING id, "from", "to", amount, currency, description, status, payos_order_code, created_at;

-- name: ListTransactionsByUserID :many
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE ("from" = @tx_user_id OR "to" = @tx_user_id)
  AND (sqlc.arg(search)::text = ''
       OR position(lower(sqlc.arg(search)::text) IN lower(COALESCE(description, ''))) > 0
       OR position(lower(sqlc.arg(search)::text) IN id::text) > 0
       OR COALESCE(payos_order_code::text, '') = sqlc.arg(search)::text)
  -- The kinds mirror how the client labels a row: a trade, a top-up, a refund or a spend, and coins in or out.
  AND CASE sqlc.arg(kind)::text
        WHEN '' THEN true
        WHEN 'trade' THEN currency::text = 'COIN' AND COALESCE("from", '') <> '' AND COALESCE("to", '') <> ''
        WHEN 'topup' THEN payos_order_code IS NOT NULL
        WHEN 'spend' THEN payos_order_code IS NULL AND COALESCE("from", '') <> ''
                          AND NOT (currency::text = 'COIN' AND COALESCE("to", '') <> '')
        WHEN 'in' THEN status::text = 'success' AND amount <> 0 AND COALESCE("to", '') = @tx_user_id
                       AND COALESCE("from", '') <> @tx_user_id
        WHEN 'out' THEN status::text = 'success' AND amount <> 0 AND COALESCE("from", '') = @tx_user_id
                        AND COALESCE("to", '') <> @tx_user_id
        ELSE false
      END
ORDER BY created_at DESC, id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountTransactionsByUserID :one
SELECT COUNT(*)
FROM public.transactions
WHERE ("from" = @tx_user_id OR "to" = @tx_user_id)
  AND (sqlc.arg(search)::text = ''
       OR position(lower(sqlc.arg(search)::text) IN lower(COALESCE(description, ''))) > 0
       OR position(lower(sqlc.arg(search)::text) IN id::text) > 0
       OR COALESCE(payos_order_code::text, '') = sqlc.arg(search)::text)
  -- The kinds mirror how the client labels a row: a trade, a top-up, a refund or a spend, and coins in or out.
  AND CASE sqlc.arg(kind)::text
        WHEN '' THEN true
        WHEN 'trade' THEN currency::text = 'COIN' AND COALESCE("from", '') <> '' AND COALESCE("to", '') <> ''
        WHEN 'topup' THEN payos_order_code IS NOT NULL
        WHEN 'spend' THEN payos_order_code IS NULL AND COALESCE("from", '') <> ''
                          AND NOT (currency::text = 'COIN' AND COALESCE("to", '') <> '')
        WHEN 'in' THEN status::text = 'success' AND amount <> 0 AND COALESCE("to", '') = @tx_user_id
                       AND COALESCE("from", '') <> @tx_user_id
        WHEN 'out' THEN status::text = 'success' AND amount <> 0 AND COALESCE("from", '') = @tx_user_id
                        AND COALESCE("to", '') <> @tx_user_id
        ELSE false
      END;

-- Top-ups still waiting for payment, oldest first, for the expiry job.
-- name: ListPendingTopUps :many
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE status = 'pending' AND payos_order_code IS NOT NULL AND created_at < @created_before
ORDER BY created_at, id
LIMIT @page_limit;

-- name: ListActiveCoinPackages :many
SELECT id, name, price, description, amount, currency, is_active
FROM public.coin_packages
WHERE is_active
ORDER BY price ASC;

-- name: GetCoinPackageByID :one
SELECT id, name, price, description, amount, currency, is_active
FROM public.coin_packages
WHERE id = @id;

-- The owner of a top-up, for the deposit email: name, address and role. No credential or profile column is read.
-- name: GetUserContact :one
SELECT name, email, COALESCE(role, 'candidate')::text AS role
FROM public.users
WHERE id = @id;

-- Pending PayOS orders old enough to ask PayOS about, least recently checked first.
-- name: ListPendingDeposits :many
SELECT payos_order_code::bigint AS order_code
FROM public.transactions
WHERE status = 'pending' AND payos_order_code IS NOT NULL AND payos_order_code ~ '^[0-9]+$'
  AND created_at < @created_before
ORDER BY reconcile_checked_at NULLS FIRST, created_at
LIMIT @batch_size;

-- name: MarkDepositChecked :exec
UPDATE public.transactions
SET reconcile_checked_at = @checked_at
WHERE payos_order_code = @payos_order_code;

-- Locks the recipient against a concurrent account erasure (FOR UPDATE on the same row) until the payment
-- commits. No row means the account is gone.
-- name: LockPaymentRecipient :one
SELECT id FROM public.users WHERE id = @id FOR KEY SHARE;
