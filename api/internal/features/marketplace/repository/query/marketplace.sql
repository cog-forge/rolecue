-- Avatar Marketplace listings (KAN-363 seller, KAN-365 admin, KAN-367 catalog). Schema: migration 000036.
-- Every state change is one guarded UPDATE: the status and the caller's updated_at are part of the WHERE
-- clause (compare-and-set), so a stale request matches no row and nothing is written.

-- name: LockMarketplaceUser :one
SELECT id FROM public.users
WHERE id = $1 AND coalesce(role, 'candidate') IN ('candidate', 'recruiter')
  AND email_verified AND NOT (coalesce(is_locked, false) AND (lock_expires_at IS NULL OR lock_expires_at > now()))
FOR SHARE;

-- name: GetOwnedAvatarAsset :one
SELECT a.id AS asset_id, a.created_by, a.status
FROM public.avatars av
JOIN public.inventories inv ON inv.id = av.inventory_id
JOIN public.avatar_assets a ON a.id = av.asset_id
WHERE av.id = $1 AND inv.user_id = $2;

-- name: GetSellerAvatarForAsset :one
-- One avatar of the seller that carries the asset, the oldest first, so the browser can render a preview of it.
SELECT av.id
FROM public.avatars av
JOIN public.inventories inv ON inv.id = av.inventory_id
WHERE av.asset_id = $1 AND inv.user_id = $2
ORDER BY av.created_at, av.id
LIMIT 1;

-- name: CreateListing :one
INSERT INTO public.avatar_listings (seller_id, asset_id, title, description, default_personality, price_coins, rights_note)
SELECT sqlc.arg(seller_id)::uuid, a.id, sqlc.arg(title), sqlc.narg(description), sqlc.arg(default_personality), sqlc.arg(price_coins), sqlc.arg(rights_note)
FROM public.avatars av
JOIN public.inventories inv ON inv.id = av.inventory_id
JOIN public.avatar_assets a ON a.id = av.asset_id
WHERE av.id = sqlc.arg(avatar_id) AND inv.user_id = sqlc.arg(seller_id)
  AND a.created_by = sqlc.arg(seller_id) AND a.status = 'ready'
RETURNING id;

-- name: ListEligibleAvatars :many
SELECT av.id AS avatar_id, a.id AS asset_id, av.name
FROM public.avatars av
JOIN public.inventories inv ON inv.id = av.inventory_id
JOIN public.avatar_assets a ON a.id = av.asset_id
WHERE inv.user_id = $1 AND a.created_by = $1 AND a.status = 'ready'
  AND NOT EXISTS (SELECT 1 FROM public.avatar_listings l WHERE l.asset_id = a.id)
ORDER BY av.created_at DESC, av.id;

-- name: GetListing :one
SELECT sqlc.embed(l), a.status AS asset_status, u.name AS seller_name, u.email AS seller_email
FROM public.avatar_listings l
JOIN public.avatar_assets a ON a.id = l.asset_id
JOIN public.users u ON u.id = l.seller_id
WHERE l.id = $1;

-- name: ListSellerListings :many
SELECT sqlc.embed(l), a.status AS asset_status, u.name AS seller_name
FROM public.avatar_listings l
JOIN public.avatar_assets a ON a.id = l.asset_id
JOIN public.users u ON u.id = l.seller_id
WHERE l.seller_id = $1 AND (sqlc.narg(status)::text IS NULL OR l.status = sqlc.narg(status)::text)
ORDER BY l.updated_at DESC, l.id
LIMIT $2 OFFSET $3;

-- name: CountSellerListings :one
SELECT count(*) FROM public.avatar_listings l
WHERE l.seller_id = $1 AND (sqlc.narg(status)::text IS NULL OR l.status = sqlc.narg(status)::text);

-- name: UpdateListingPayload :one
UPDATE public.avatar_listings
SET title = sqlc.arg(title), description = sqlc.narg(description), default_personality = sqlc.arg(default_personality),
    price_coins = sqlc.arg(price_coins), rights_note = sqlc.arg(rights_note), updated_at = now()
WHERE id = sqlc.arg(id) AND seller_id = sqlc.arg(seller_id) AND status IN ('draft', 'rejected')
  AND updated_at = sqlc.arg(expected_updated_at)
RETURNING id;

-- A rejected listing may only be resubmitted after an edit: rejection stamps updated_at = reviewed_at, an
-- edit moves updated_at past it. The seller must still own an avatar of the asset and the asset must be ready.
-- name: SubmitListing :one
-- Every submit records the seller's consent to share the avatar's personal image, and which wording it was.
UPDATE public.avatar_listings l
SET status = 'pending', updated_at = now(),
    image_sharing_consent_at = now(), image_sharing_consent_version = sqlc.arg(consent_version)::text
WHERE l.id = sqlc.arg(id) AND l.seller_id = sqlc.arg(seller_id) AND l.status IN ('draft', 'rejected')
  AND l.updated_at = sqlc.arg(expected_updated_at)
  AND (l.status = 'draft' OR l.updated_at > l.reviewed_at)
  AND EXISTS (SELECT 1 FROM public.avatar_assets a WHERE a.id = l.asset_id AND a.status = 'ready' AND a.created_by = l.seller_id)
  AND EXISTS (SELECT 1 FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id
              WHERE av.asset_id = l.asset_id AND inv.user_id = l.seller_id)
RETURNING id;

-- name: DelistListing :one
UPDATE public.avatar_listings
SET status = 'delisted', updated_at = now()
WHERE id = sqlc.arg(id) AND seller_id = sqlc.arg(seller_id) AND status = 'active' AND updated_at = sqlc.arg(expected_updated_at)
RETURNING id;

-- name: DeleteSellerListing :one
DELETE FROM public.avatar_listings
WHERE id = sqlc.arg(id) AND seller_id = sqlc.arg(seller_id) AND status IN ('draft', 'rejected')
RETURNING id;

-- name: ListAdminListings :many
SELECT sqlc.embed(l), a.status AS asset_status, u.name AS seller_name
FROM public.avatar_listings l
JOIN public.avatar_assets a ON a.id = l.asset_id
JOIN public.users u ON u.id = l.seller_id
WHERE (sqlc.narg(status)::text IS NULL OR l.status = sqlc.narg(status)::text)
ORDER BY l.updated_at, l.id
LIMIT $1 OFFSET $2;

-- name: CountAdminListings :one
SELECT count(*) FROM public.avatar_listings l
WHERE (sqlc.narg(status)::text IS NULL OR l.status = sqlc.narg(status)::text);

-- Review is by exact payload: only the pending listing whose updated_at the Admin loaded can be decided.
-- name: ApproveListing :one
UPDATE public.avatar_listings l
SET status = 'active', reviewed_by = sqlc.arg(admin_id), reviewed_at = now(), review_note = NULL, updated_at = now()
WHERE l.id = sqlc.arg(id) AND l.status = 'pending' AND l.updated_at = sqlc.arg(expected_updated_at)
  AND l.image_sharing_consent_at IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.avatar_assets a WHERE a.id = l.asset_id AND a.status = 'ready')
RETURNING id;

-- name: RejectListing :one
UPDATE public.avatar_listings
SET status = 'rejected', reviewed_by = sqlc.arg(admin_id), reviewed_at = now(), review_note = sqlc.arg(reason), updated_at = now()
WHERE id = sqlc.arg(id) AND status = 'pending' AND updated_at = sqlc.arg(expected_updated_at)
RETURNING id;

-- name: SuspendListing :one
UPDATE public.avatar_listings
SET status = 'suspended', reviewed_by = sqlc.arg(admin_id), reviewed_at = now(), review_note = sqlc.arg(reason), updated_at = now()
WHERE id = sqlc.arg(id) AND status = 'active'
RETURNING id;

-- Catalog: active listings of a ready asset. already_owned reads the caller's inventory rows, never a
-- transaction description. The pattern matches the title or the seller's display name; every filter is off when its
-- argument is NULL (or false). popular orders by how many people other than the seller hold the avatar.
-- name: ListCatalog :many
SELECT l.id, l.asset_id, l.title, l.description, l.default_personality, l.price_coins, l.created_at, u.name AS seller_name,
       (l.seller_id = sqlc.arg(caller_id)::uuid) AS is_own_listing,
       EXISTS (SELECT 1 FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id
               WHERE av.asset_id = l.asset_id AND inv.user_id = sqlc.arg(caller_id)::uuid) AS already_owned
FROM public.avatar_listings l
JOIN public.avatar_assets a ON a.id = l.asset_id AND a.status = 'ready'
JOIN public.users u ON u.id = l.seller_id
WHERE l.status = 'active' AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))
  AND (sqlc.narg(pattern)::text IS NULL OR l.title ILIKE sqlc.narg(pattern)::text ESCAPE '\' OR u.name ILIKE sqlc.narg(pattern)::text ESCAPE '\')
  AND (sqlc.narg(min_price)::integer IS NULL OR l.price_coins >= sqlc.narg(min_price)::integer)
  AND (sqlc.narg(max_price)::integer IS NULL OR l.price_coins <= sqlc.narg(max_price)::integer)
  AND (NOT sqlc.arg(available_only)::boolean OR (l.seller_id <> sqlc.arg(caller_id)::uuid AND NOT EXISTS (
        SELECT 1 FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id
        WHERE av.asset_id = l.asset_id AND inv.user_id = sqlc.arg(caller_id)::uuid)))
ORDER BY
  CASE WHEN sqlc.arg(sort)::text = 'price_asc' THEN l.price_coins END,
  CASE WHEN sqlc.arg(sort)::text = 'price_desc' THEN l.price_coins END DESC,
  CASE WHEN sqlc.arg(sort)::text = 'title_asc' THEN lower(l.title) END,
  CASE WHEN sqlc.arg(sort)::text = 'popular' THEN (
    SELECT count(DISTINCT inv.user_id) FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id
    WHERE av.asset_id = l.asset_id AND inv.user_id <> l.seller_id) END DESC,
  l.created_at DESC, l.id DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountCatalog :one
SELECT count(*) FROM public.avatar_listings l
JOIN public.avatar_assets a ON a.id = l.asset_id AND a.status = 'ready'
JOIN public.users u ON u.id = l.seller_id
WHERE l.status = 'active' AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))
  AND (sqlc.narg(pattern)::text IS NULL OR l.title ILIKE sqlc.narg(pattern)::text ESCAPE '\' OR u.name ILIKE sqlc.narg(pattern)::text ESCAPE '\')
  AND (sqlc.narg(min_price)::integer IS NULL OR l.price_coins >= sqlc.narg(min_price)::integer)
  AND (sqlc.narg(max_price)::integer IS NULL OR l.price_coins <= sqlc.narg(max_price)::integer)
  AND (NOT sqlc.arg(available_only)::boolean OR (l.seller_id <> sqlc.arg(caller_id)::uuid AND NOT EXISTS (
        SELECT 1 FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id
        WHERE av.asset_id = l.asset_id AND inv.user_id = sqlc.arg(caller_id)::uuid)));

-- name: GetCatalogListing :one
SELECT l.id, l.asset_id, l.title, l.description, l.default_personality, l.price_coins, l.created_at, u.name AS seller_name, a.model_path,
       (l.seller_id = sqlc.arg(caller_id)::uuid) AS is_own_listing,
       EXISTS (SELECT 1 FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id
               WHERE av.asset_id = l.asset_id AND inv.user_id = sqlc.arg(caller_id)::uuid) AS already_owned
FROM public.avatar_listings l
JOIN public.avatar_assets a ON a.id = l.asset_id AND a.status = 'ready'
JOIN public.users u ON u.id = l.seller_id
WHERE l.id = sqlc.arg(id) AND l.status = 'active' AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()));

-- Checkout (KAN-370). Lock order of api/docs/marketplace-checkout-api.md: buyer user (LockMarketplaceUser, shared),
-- buyer inventory, listing, asset (both shared), then the wallets inside ledger.MarketplaceTransfer.

-- name: EnsureBuyerInventory :exec
INSERT INTO public.inventories (user_id, slot) VALUES ($1, sqlc.arg(initial_capacity)::integer)
ON CONFLICT (user_id) DO NOTHING;

-- name: LockBuyerInventory :one
SELECT id FROM public.inventories WHERE user_id = $1 FOR UPDATE;

-- The buyer's ledger row for an idempotency key, read under the inventory lock that serializes the buyer's purchases.
-- "from"/"to" hold user ids as text; the unique index is on ("from", idempotency_key).
-- name: GetPurchaseTransferByKey :one
SELECT id, "to", amount, currency, status::text AS status, created_at
FROM public.transactions
WHERE "from" = sqlc.arg(buyer)::text AND idempotency_key = sqlc.arg(idempotency_key)::text;

-- By id only, no status filter: a suspend or delist that committed first is re-read here and refused by the caller.
-- FOR SHARE blocks a concurrent suspend/delist (an UPDATE) until this purchase commits.
-- name: LockListingForPurchase :one
SELECT id, seller_id, asset_id, status, title, default_personality, price_coins
FROM public.avatar_listings WHERE id = $1 FOR SHARE;

-- The asset delete path locks the asset FOR UPDATE, so a share lock keeps it alive until the grant commits.
-- name: LockAssetForPurchase :one
SELECT status FROM public.avatar_assets WHERE id = $1 FOR SHARE;

-- name: BuyerOwnsAsset :one
SELECT EXISTS (
  SELECT 1 FROM public.avatars a JOIN public.inventories i ON i.id = a.inventory_id
  WHERE i.user_id = $1 AND a.asset_id = $2);

-- The owned avatar of a purchase: it points at the shared asset (avatars has no model path of its own). The caller has
-- the asset locked FOR SHARE. Zero rows means the inventory is full; the caller rolls the transaction back.
-- name: GrantPurchasedAvatar :one
INSERT INTO public.avatars (inventory_id, name, asset_id, personality)
SELECT i.id, sqlc.arg(name)::text, sqlc.arg(asset_id)::uuid, sqlc.arg(personality)::text
FROM public.inventories i
WHERE i.user_id = sqlc.arg(user_id)
  AND (SELECT count(*) FROM public.avatars a WHERE a.inventory_id = i.id) < i.slot
RETURNING id, name, personality, created_at, updated_at;

-- name: GetBuyerAvatarOfAsset :one
SELECT a.id, a.name, a.personality, a.created_at, a.updated_at
FROM public.avatars a JOIN public.inventories i ON i.id = a.inventory_id
WHERE i.user_id = $1 AND a.asset_id = $2
ORDER BY a.created_at DESC, a.id DESC
LIMIT 1;

-- name: GetBuyerBalance :one
SELECT balance FROM public.wallets WHERE user_id = $1;

-- The asset of a listing, without a lock: a replay only needs it to find the buyer's current copy.
-- name: GetListingAsset :one
SELECT asset_id FROM public.avatar_listings WHERE id = $1;

-- The address of a seller or buyer, for the marketplace emails. No other account column is read.
-- name: GetUserEmail :one
SELECT email FROM public.users WHERE id = @id;

-- Whether the seller's account is locked right now. A lock that has expired does not count. Read without a
-- lock: the buyer's own user lock is the only user row the checkout locks.
-- name: IsSellerLocked :one
SELECT (is_locked IS TRUE AND (lock_expires_at IS NULL OR lock_expires_at > now()))::boolean AS locked
FROM public.users WHERE id = $1;
