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
INSERT INTO public.transactions ("from", "to", amount, currency, description, status, payos_order_code)
VALUES (@tx_from, @tx_to, @amount, @currency, @description, @status, @payos_order_code)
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
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE payos_order_code = @payos_order_code
FOR UPDATE;

-- name: UpdateTransactionStatus :one
UPDATE public.transactions
SET status = @status
WHERE id = @id
RETURNING id, "from", "to", amount, currency, description, status, payos_order_code, created_at;

-- name: ListTransactionsByUserID :many
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE "from" = @tx_user_id OR "to" = @tx_user_id
ORDER BY created_at DESC, id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountTransactionsByUserID :one
SELECT COUNT(*)
FROM public.transactions
WHERE "from" = @tx_user_id OR "to" = @tx_user_id;

-- Top-ups still waiting for payment, oldest first, for the expiry job.
-- name: ListPendingTopUps :many
SELECT id, "from", "to", amount, currency, description, status, payos_order_code, created_at
FROM public.transactions
WHERE status = 'pending' AND currency = 'VND' AND payos_order_code IS NOT NULL AND created_at < @created_before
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
