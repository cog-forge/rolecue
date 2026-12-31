package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/inventory/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
	// prices, when set, supplies the slot price an Admin can change; without it domain.PricePerSlot stands.
	prices bizsettings.Source
}

func NewRepository(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }

// SetPriceSource makes the avatar slot price follow the live business settings. Nil keeps domain.PricePerSlot.
// Set it before the repository serves requests.
func (r *Repository) SetPriceSource(source bizsettings.Source) { r.prices = source }

// slotPrice is what one avatar storage slot costs now, in coins.
func (r *Repository) slotPrice(ctx context.Context) int32 {
	if r.prices != nil {
		if p := r.prices.Current(ctx).InventorySlotPriceCoins; p > 0 {
			return p
		}
	}
	return domain.PricePerSlot
}

func persistenceError(err error) error {
	return apperror.Wrap(apperror.CodeInternal, "unable to load or save avatar inventory", err)
}

// Holding a shared user lock until commit serializes role/lock changes with writes.
func (r *Repository) beginOwner(ctx context.Context, owner uuid.UUID) (pgx.Tx, *Queries, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, nil, persistenceError(err)
	}
	queries := New(tx)
	if _, err := queries.LockInventoryOwner(ctx, owner); err != nil {
		_ = tx.Rollback(context.Background())
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, apperror.New(apperror.CodeForbidden, "account is no longer permitted to access a personal avatar inventory")
		}
		return nil, nil, persistenceError(err)
	}
	return tx, queries, nil
}

func (r *Repository) Summary(ctx context.Context, owner uuid.UUID) (domain.Capacity, error) {
	tx, queries, err := r.beginOwner(ctx, owner)
	if err != nil {
		return domain.Capacity{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := queries.EnsureInventory(ctx, EnsureInventoryParams{UserID: owner, InitialCapacity: domain.InitialCapacity}); err != nil {
		return domain.Capacity{}, persistenceError(err)
	}
	row, err := queries.GetInventoryCapacity(ctx, owner)
	if err != nil {
		return domain.Capacity{}, persistenceError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.Capacity{}, persistenceError(err)
	}
	return capacityOf(row), nil
}

func capacityOf(row GetInventoryCapacityRow) domain.Capacity {
	available := max(int64(row.Slot)-row.Used, 0)
	return domain.Capacity{Capacity: row.Slot, Used: row.Used, Available: available, IsFull: row.Used >= int64(row.Slot)}
}

func (r *Repository) Create(ctx context.Context, owner uuid.UUID, name, personality, modelPath string) (domain.Avatar, error) {
	return r.create(ctx, owner, name, personality, modelPath, domain.SourceConverted, nil)
}

// CreateUploaded stores a ready-made VRM the owner uploaded: same asset-plus-avatar unit as Create, marked as
// uploaded and carrying the sanitized VRM meta.
func (r *Repository) CreateUploaded(ctx context.Context, owner uuid.UUID, name, personality, modelPath string, meta domain.VRMMeta) (domain.Avatar, error) {
	return r.create(ctx, owner, name, personality, modelPath, domain.SourceUploaded, &meta)
}

func (r *Repository) create(ctx context.Context, owner uuid.UUID, name, personality, modelPath, source string, meta *domain.VRMMeta) (domain.Avatar, error) {
	var metaJSON []byte
	if meta != nil {
		encoded, err := json.Marshal(meta)
		if err != nil {
			return domain.Avatar{}, persistenceError(err)
		}
		metaJSON = encoded
	}
	tx, queries, err := r.beginOwner(ctx, owner)
	if err != nil {
		return domain.Avatar{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := queries.EnsureInventory(ctx, EnsureInventoryParams{UserID: owner, InitialCapacity: domain.InitialCapacity}); err != nil {
		return domain.Avatar{}, persistenceError(err)
	}
	if _, err := queries.LockAvatarInventory(ctx, owner); err != nil {
		return domain.Avatar{}, persistenceError(err)
	}
	// The asset and the avatar are one unit: a full inventory rolls the asset back with the failed insert.
	assetID, err := queries.InsertAvatarAsset(ctx, InsertAvatarAssetParams{CreatedBy: owner, ModelPath: modelPath, Source: source, VrmMeta: metaJSON})
	if err != nil {
		return domain.Avatar{}, persistenceError(err)
	}
	row, err := queries.InsertInventoryAvatar(ctx, InsertInventoryAvatarParams{UserID: owner, Name: name, Personality: personality, AssetID: assetID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.Avatar{}, apperror.New(apperror.CodeInventoryFull, "avatar inventory is full")
		}
		return domain.Avatar{}, persistenceError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.Avatar{}, persistenceError(err)
	}
	return domain.Avatar{ID: row.ID, Name: row.Name, Personality: row.Personality, CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time, Source: source, VRM: meta}, nil
}

// avatarOf builds the public avatar from a row. A meta document that no longer decodes is dropped rather than
// failing the whole list: the model itself is unaffected.
func avatarOf(id uuid.UUID, name, personality string, created, updated pgtype.Timestamptz, source string, meta []byte) domain.Avatar {
	avatar := domain.Avatar{ID: id, Name: name, Personality: personality, CreatedAt: created.Time, UpdatedAt: updated.Time, Source: source}
	if len(meta) > 0 {
		var decoded domain.VRMMeta
		if json.Unmarshal(meta, &decoded) == nil {
			avatar.VRM = &decoded
		}
	}
	return avatar
}

func (r *Repository) List(ctx context.Context, owner uuid.UUID, limit, offset int32) ([]domain.Avatar, int64, error) {
	// Initialize at READ COMMITTED: ON CONFLICT waits for another initializer and
	// the next statement can see its row. Do not upsert inside REPEATABLE READ.
	tx, queries, err := r.beginOwner(ctx, owner)
	if err != nil {
		return nil, 0, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := queries.EnsureInventory(ctx, EnsureInventoryParams{UserID: owner, InitialCapacity: domain.InitialCapacity}); err != nil {
		return nil, 0, persistenceError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, 0, persistenceError(err)
	}

	readTx, err := r.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	defer func() { _ = readTx.Rollback(context.Background()) }()
	queries = New(readTx)
	total, err := queries.CountInventoryAvatars(ctx, owner)
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	rows, err := queries.ListInventoryAvatars(ctx, ListInventoryAvatarsParams{UserID: owner, PageLimit: limit, PageOffset: offset})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	items := make([]domain.Avatar, 0, len(rows))
	for _, row := range rows {
		avatar := avatarOf(row.ID, row.Name, row.Personality, row.CreatedAt, row.UpdatedAt, row.Source, row.VrmMeta)
		avatar.Purchased = row.Purchased
		avatar.Gender = domain.ModelGender(row.ModelPath, row.VrmMeta)
		if row.ListingID.Valid {
			avatar.Listing = &domain.AvatarListing{ID: row.ListingID.Bytes, Status: row.ListingStatus}
		}
		items = append(items, avatar)
	}
	if err := readTx.Commit(ctx); err != nil {
		return nil, 0, persistenceError(err)
	}
	return items, total, nil
}

// CountRecentAvatars is how many avatars the owner created since the given time.
func (r *Repository) CountRecentAvatars(ctx context.Context, owner uuid.UUID, since time.Time) (int64, error) {
	count, err := New(r.pool).CountRecentInventoryAvatars(ctx, CountRecentInventoryAvatarsParams{OwnerID: owner, Since: pgtype.Timestamptz{Time: since, Valid: true}})
	if err != nil {
		return 0, persistenceError(err)
	}
	return count, nil
}

func (r *Repository) Get(ctx context.Context, owner, id uuid.UUID) (domain.StoredAvatar, error) {
	tx, queries, err := r.beginOwner(ctx, owner)
	if err != nil {
		return domain.StoredAvatar{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	row, err := queries.GetInventoryAvatar(ctx, GetInventoryAvatarParams{OwnerID: owner, AvatarID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.StoredAvatar{}, avatarNotFound()
	}
	if err != nil {
		return domain.StoredAvatar{}, persistenceError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.StoredAvatar{}, persistenceError(err)
	}
	return domain.StoredAvatar{Avatar: avatarOf(row.ID, row.Name, row.Personality, row.CreatedAt, row.UpdatedAt, row.Source, row.VrmMeta), ModelPath: row.ModelPath}, nil
}

// PurchaseSlot debits amount slots at PricePerSlot through the shared ledger and adds them to the
// inventory in one transaction. The inventory row is locked before the ledger locks the wallet row, so
// concurrent purchases queue up and each debits the balance it reads under the lock; a top-up is never
// overwritten. A missing wallet or a low balance is INSUFFICIENT_BALANCE and rolls everything back.
//
// A non-empty idempotencyKey is stored on the ledger row. A repeat with the same key and amount debits
// nothing and returns the current summary and balance; the same key with another amount is refused.
func (r *Repository) PurchaseSlot(ctx context.Context, owner uuid.UUID, amount int32, idempotencyKey string) (domain.SlotPurchase, error) {
	tx, queries, err := r.beginOwner(ctx, owner)
	if err != nil {
		return domain.SlotPurchase{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := queries.EnsureInventory(ctx, EnsureInventoryParams{UserID: owner, InitialCapacity: domain.InitialCapacity}); err != nil {
		return domain.SlotPurchase{}, persistenceError(err)
	}
	if _, err := queries.LockAvatarInventory(ctx, owner); err != nil {
		return domain.SlotPurchase{}, persistenceError(err)
	}
	price := r.slotPrice(ctx)
	replayed := false
	if idempotencyKey != "" {
		// The inventory row lock serializes this owner's purchases, so a duplicate submit finds the
		// first one's ledger row here instead of racing it.
		paid, err := queries.GetSlotPurchaseByKey(ctx, GetSlotPurchaseByKeyParams{Payer: owner.String(), IdempotencyKey: &idempotencyKey})
		switch {
		case err == nil:
			if paid != amount*price {
				return domain.SlotPurchase{}, apperror.New(apperror.CodeValidation, "Idempotency-Key was already used for a different purchase")
			}
			replayed = true
		case !errors.Is(err, pgx.ErrNoRows):
			return domain.SlotPurchase{}, persistenceError(err)
		}
	}
	if !replayed {
		description := fmt.Sprintf("Avatar inventory, %d slots", amount)
		if err := ledger.DebitKeyed(ctx, tx, owner, amount*price, description, idempotencyKey); err != nil {
			return domain.SlotPurchase{}, uniqueKeyError(err)
		}
		updated, err := queries.UpdateInventorySlot(ctx, UpdateInventorySlotParams{UserID: owner, Amount: amount, MaxSlots: domain.MaxInventorySlots})
		if err != nil {
			return domain.SlotPurchase{}, persistenceError(err)
		}
		if updated == 0 {
			// Returning rolls the debit back with everything else.
			return domain.SlotPurchase{}, apperror.New(apperror.CodeInventoryFull, "inventory capacity limit reached")
		}
	}
	row, err := queries.GetInventoryCapacity(ctx, owner)
	if err != nil {
		return domain.SlotPurchase{}, persistenceError(err)
	}
	balance, err := queries.GetWalletBalance(ctx, owner)
	if err != nil {
		return domain.SlotPurchase{}, persistenceError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.SlotPurchase{}, persistenceError(err)
	}
	return domain.SlotPurchase{Capacity: capacityOf(row), Balance: balance}, nil
}

// Delete removes the owner's avatar row. When that leaves its asset without any avatar or listing, the asset row
// goes too and purge receives the stored model key before the transaction commits, unless another asset still
// stores the same key (legacy rows may share one): an object that anything still references is never deleted.
// purge deletes the object: when it fails the transaction rolls back, so the row and the object never disagree
// silently and the owner can simply delete again. A crash between purge and commit leaves a row without an
// object; the next delete tolerates the missing object and removes the row.
func (r *Repository) Delete(ctx context.Context, owner, id uuid.UUID, purge func(context.Context, string) error) error {
	tx, queries, err := r.beginOwner(ctx, owner)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	assetID, err := queries.DeleteInventoryAvatar(ctx, DeleteInventoryAvatarParams{OwnerID: owner, AvatarID: id})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return avatarNotFound()
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" && pgErr.ConstraintName != "" && pgErr.ConstraintName != "avatars_asset_id_fkey" {
			return apperror.New(apperror.CodeAvatarInUse, "avatar is used by a job posting or interview")
		}
		return persistenceError(err)
	}
	if _, err := queries.LockAvatarAsset(ctx, assetID); err != nil {
		return persistenceError(err)
	}
	blockingListing, err := queries.AssetHasBlockingListing(ctx, AssetHasBlockingListingParams{AssetID: assetID, SellerID: owner})
	if err != nil {
		return persistenceError(err)
	}
	if blockingListing {
		return apperror.New(apperror.CodeAvatarInUse, "avatar is referenced by a marketplace listing; delete or delist the listing first")
	}
	if err := r.cleanupAsset(ctx, queries, assetID, purge); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return persistenceError(err)
	}
	return nil
}

// cleanupAsset deletes the asset when nothing references it and purges its object when no other asset stores
// the same key. The caller has already locked the asset row with LockAvatarAsset.
func (r *Repository) cleanupAsset(ctx context.Context, queries *Queries, assetID uuid.UUID, purge func(context.Context, string) error) error {
	modelPath, err := queries.DeleteUnreferencedAsset(ctx, assetID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // still used by another avatar or a listing
	}
	if err != nil {
		return persistenceError(err)
	}
	shared, err := queries.ModelPathInUse(ctx, modelPath)
	if err != nil {
		return persistenceError(err)
	}
	if shared {
		return nil
	}
	return purge(ctx, modelPath)
}

// ModelKeyReferenced reports whether any asset stores the object key. It guards the cleanup of an upload whose
// database step failed: after an ambiguous commit error the row may exist, and a referenced object is kept.
func (r *Repository) ModelKeyReferenced(ctx context.Context, key string) (bool, error) {
	used, err := New(r.pool).ModelPathInUse(ctx, key)
	if err != nil {
		return false, persistenceError(err)
	}
	return used, nil
}

// uniqueKeyError reports the unique index on the idempotency key. The lookup under the inventory lock
// makes it unreachable for one owner; it stays as the backstop, answering as a refused reuse.
func uniqueKeyError(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		if pgErr := (*pgconn.PgError)(nil); errors.As(appErr.Err, &pgErr) && pgErr.Code == "23505" {
			return apperror.New(apperror.CodeValidation, "Idempotency-Key is already in use")
		}
	}
	return err
}

func avatarNotFound() error { return apperror.New(apperror.CodeAvatarNotFound, "avatar not found") }
