package repository

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	quotaEvent func(context.Context, uuid.UUID, string)
	pool       *pgxpool.Pool
	queries    *Queries
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, queries: New(pool)}
}

func (r *Repository) List(ctx context.Context, filter domain.ListFilter) (domain.List, error) {
	role := filter.Role
	if role == "all" {
		role = ""
	}
	if role == "" && filter.Filter != "" && filter.Filter != "all" && filter.Filter != "locked" {
		role = filter.Filter
	}
	status := filter.Status
	if status == "all" {
		status = ""
	}
	pattern := "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(filter.Search) + "%"
	row, err := r.queries.ListManagedAccounts(ctx, ListManagedAccountsParams{
		Search:       filter.Search,
		Pattern:      pattern,
		RoleFilter:   role,
		StatusFilter: status,
		LockedOnly:   filter.Filter == "locked",
		Now:          pgtype.Timestamptz{Time: time.Now(), Valid: true},
		PageLimit:    filter.Limit,
		PageOffset:   filter.Offset,
	})
	if err != nil {
		return domain.List{}, persistenceError(err)
	}
	result := domain.List{Total: row.Total}
	if err := json.Unmarshal(row.Users, &result.Users); err != nil {
		return domain.List{}, persistenceError(err)
	}
	return result, nil
}

func (r *Repository) AdjustWallet(ctx context.Context, actorAdminID, targetUserID uuid.UUID, req domain.WalletAdjustRequest) (domain.WalletAdjustResult, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return domain.WalletAdjustResult{}, persistenceError(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if _, err := tx.Exec(ctx, "SET LOCAL lock_timeout = '10s'"); err != nil {
		return domain.WalletAdjustResult{}, persistenceError(err)
	}
	q := New(tx)
	if err := q.AcquireAccountRequestLock(ctx, "rolecue-account-lock:"+targetUserID.String()); err != nil {
		return domain.WalletAdjustResult{}, persistenceError(err)
	}
	account, err := getAccount(ctx, q, targetUserID)
	if err != nil {
		return domain.WalletAdjustResult{}, err
	}
	if account.Role != "candidate" && account.Role != "recruiter" {
		return domain.WalletAdjustResult{}, apperror.New(apperror.CodeForbidden, "only Candidate and Recruiter wallets can be adjusted")
	}

	scopedKey := adminAdjustmentKey(targetUserID, req.IdempotencyKey)
	if existing, err := q.FindAdminAuditByKey(ctx, scopedKey); err == nil {
		if existing.TargetUserID != targetUserID || existing.DeltaAmount == nil || *existing.DeltaAmount != req.Delta {
			return domain.WalletAdjustResult{}, apperror.New(apperror.CodeValidation, "idempotency key already used for a different adjustment")
		}
		var txID uuid.UUID
		if existing.TransactionID.Valid {
			txID = uuid.UUID(existing.TransactionID.Bytes)
		}
		if err := tx.Commit(ctx); err != nil {
			return domain.WalletAdjustResult{}, persistenceError(err)
		}
		return domain.WalletAdjustResult{
			User:          account,
			TransactionID: txID,
			Delta:         req.Delta,
			Replayed:      true,
		}, nil
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return domain.WalletAdjustResult{}, persistenceError(err)
	}

	adj, err := ledger.AdminAdjust(ctx, tx, targetUserID, req.Delta, "Admin adjustment: "+req.Reason, scopedKey)
	if err != nil {
		return domain.WalletAdjustResult{}, err
	}
	beforeJSON, _ := json.Marshal(map[string]any{"coin_balance": adj.BalanceBefore})
	afterJSON, _ := json.Marshal(map[string]any{"coin_balance": adj.BalanceAfter})
	delta := req.Delta
	pgTxID := pgtype.UUID{Bytes: adj.TransactionID, Valid: true}
	if err := q.InsertAdminAuditLog(ctx, InsertAdminAuditLogParams{
		ActorAdminID:   actorAdminID,
		TargetUserID:   targetUserID,
		Action:         "wallet_adjust",
		DeltaAmount:    &delta,
		BeforeState:    beforeJSON,
		AfterState:     afterJSON,
		Reason:         req.Reason,
		TransactionID:  pgTxID,
		IdempotencyKey: &scopedKey,
	}); err != nil {
		return domain.WalletAdjustResult{}, persistenceError(err)
	}

	updated, err := getAccount(ctx, q, targetUserID)
	if err != nil {
		return domain.WalletAdjustResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.WalletAdjustResult{}, persistenceError(err)
	}
	return domain.WalletAdjustResult{
		User:          updated,
		TransactionID: adj.TransactionID,
		Delta:         req.Delta,
		Replayed:      false,
	}, nil
}

func (r *Repository) UpdateUserConfig(ctx context.Context, actorAdminID, targetUserID uuid.UUID, req domain.UserConfigRequest) (domain.Account, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return domain.Account{}, persistenceError(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if _, err := tx.Exec(ctx, "SET LOCAL lock_timeout = '10s'"); err != nil {
		return domain.Account{}, persistenceError(err)
	}
	q := New(tx)
	if err := q.AcquireAccountRequestLock(ctx, "rolecue-account-lock:"+targetUserID.String()); err != nil {
		return domain.Account{}, persistenceError(err)
	}
	account, err := getAccount(ctx, q, targetUserID)
	if err != nil {
		return domain.Account{}, err
	}
	if account.Role != "recruiter" && account.Role != "candidate" {
		return domain.Account{}, apperror.New(apperror.CodeForbidden, "per-user overrides apply only to Recruiter and Candidate accounts")
	}

	updated, err := writeConfig(ctx, q, actorAdminID, targetUserID, account, req)
	if err != nil {
		return domain.Account{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.Account{}, persistenceError(err)
	}
	return updated, nil
}

func sameLimit(a, b *int32) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

func writeConfig(ctx context.Context, q *Queries, actorAdminID, targetUserID uuid.UUID, account domain.Account, req domain.UserConfigRequest) (domain.Account, error) {
	flagsJSON, _ := json.Marshal(req.FeatureFlags)
	if len(flagsJSON) == 0 || string(flagsJSON) == "null" {
		flagsJSON = []byte("{}")
	}

	params := UpsertUserConfigParams{
		UserID:              targetUserID,
		DailyAiActionsLimit: req.DailyAIActionsLimit,
		PlanTier:            req.PlanTier,
		FeatureFlags:        flagsJSON,
		UpdatedBy:           actorAdminID,
	}
	if account.Role == "recruiter" {
		params.QuestionBankLimit = req.QuestionBankLimit
		params.MaxActiveJobPostings = req.MaxActiveJobPostings
		params.InterviewSlotPriceCoins = req.InterviewSlotPriceCoins
	} else {
		params.PracticePriceCoins = req.PracticePriceCoins
	}

	if err := q.UpsertUserConfig(ctx, params); err != nil {
		return domain.Account{}, persistenceError(err)
	}
	// A Limits-tab override outranks this value. Saving a new one here is the later decision, so the override
	// goes; left in place, the Admin would see "saved" while the Recruiter keeps the old limit.
	if account.Role == "recruiter" && !sameLimit(account.QuestionBankCustomLimit, req.QuestionBankLimit) {
		if _, err := q.db.Exec(ctx, `DELETE FROM public.account_entitlement_overrides WHERE user_id = $1 AND key = 'qbank.max_active_questions'`, targetUserID); err != nil {
			return domain.Account{}, persistenceError(err)
		}
	}

	updated, err := getAccount(ctx, q, targetUserID)
	if err != nil {
		return domain.Account{}, err
	}
	beforeJSON, _ := json.Marshal(map[string]any{
		"question_bank_limit":        account.QuestionBankCustomLimit,
		"max_active_job_postings":    account.MaxActiveJobPostingsCustom,
		"interview_slot_price_coins": account.InterviewSlotPriceCustom,
		"practice_price_coins":       account.PracticePriceCustom,
		"daily_ai_actions_limit":     account.DailyAIActionsCustom,
		"plan_tier":                  account.PlanTier,
		"feature_flags":              account.FeatureFlags,
	})
	afterJSON, _ := json.Marshal(map[string]any{
		"question_bank_limit":        updated.QuestionBankCustomLimit,
		"max_active_job_postings":    updated.MaxActiveJobPostingsCustom,
		"interview_slot_price_coins": updated.InterviewSlotPriceCustom,
		"practice_price_coins":       updated.PracticePriceCustom,
		"daily_ai_actions_limit":     updated.DailyAIActionsCustom,
		"plan_tier":                  updated.PlanTier,
		"feature_flags":              updated.FeatureFlags,
	})
	if err := q.InsertAdminAuditLog(ctx, InsertAdminAuditLogParams{
		ActorAdminID: actorAdminID,
		TargetUserID: targetUserID,
		Action:       "user_config_update",
		BeforeState:  beforeJSON,
		AfterState:   afterJSON,
		Reason:       req.Reason,
	}); err != nil {
		return domain.Account{}, persistenceError(err)
	}

	return updated, nil
}

func (r *Repository) Get(ctx context.Context, id uuid.UUID) (domain.Account, error) {
	return getAccount(ctx, r.queries, id)
}

func (r *Repository) ListAuditLogs(ctx context.Context, targetUserID uuid.UUID) ([]domain.AuditLogEntry, error) {
	rows, err := r.queries.ListAdminAuditLogsByUser(ctx, targetUserID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.AuditLogEntry, 0, len(rows))
	for _, row := range rows {
		var txID *uuid.UUID
		if row.TransactionID.Valid {
			u := uuid.UUID(row.TransactionID.Bytes)
			txID = &u
		}
		out = append(out, domain.AuditLogEntry{
			ID:             row.ID,
			ActorAdminID:   row.ActorAdminID,
			ActorAdminName: row.ActorAdminName,
			TargetUserID:   row.TargetUserID,
			Action:         row.Action,
			DeltaAmount:    row.DeltaAmount,
			BeforeState:    row.BeforeState,
			AfterState:     row.AfterState,
			Reason:         row.Reason,
			TransactionID:  txID,
			CreatedAt:      row.CreatedAt.Time,
		})
	}
	return out, nil
}

// The transaction coordinates requests; Better Auth owns the account write and session revocation.
func (r *Repository) WithAccountLock(ctx context.Context, id uuid.UUID, operation func(domain.Account) error) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return persistenceError(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if _, err := tx.Exec(ctx, "SET LOCAL lock_timeout = '10s'"); err != nil {
		return persistenceError(err)
	}
	queries := New(tx)
	if err := queries.AcquireAccountRequestLock(ctx, "rolecue-account-lock:"+id.String()); err != nil {
		return persistenceError(err)
	}
	account, err := getAccount(ctx, queries, id)
	if err != nil {
		return err
	}
	if err := operation(account); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return persistenceError(err)
	}
	return nil
}

func getAccount(ctx context.Context, queries *Queries, id uuid.UUID) (domain.Account, error) {
	data, err := queries.GetManagedAccount(ctx, id)
	if err != nil {
		return domain.Account{}, persistenceError(err)
	}
	var account domain.Account
	if err := json.Unmarshal(data, &account); err != nil {
		return domain.Account{}, persistenceError(err)
	}
	return account, nil
}

func persistenceError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.Wrap(apperror.CodeAccountNotFound, "account not found", err)
	}
	return apperror.Wrap(apperror.CodeInternal, "account persistence failed", err)
}

// RecordLockAudit writes who locked or unlocked an account, and why. The reason is the public lock reason the
// Admin typed; an unlock has none.
func (r *Repository) RecordLockAudit(ctx context.Context, actorAdminID, targetUserID uuid.UUID, locking bool, reason string) error {
	action := "account_unlock"
	if locking {
		action = "account_lock"
	}
	beforeJSON, _ := json.Marshal(map[string]any{"is_locked": !locking})
	afterJSON, _ := json.Marshal(map[string]any{"is_locked": locking})
	if reason == "" {
		reason = action
	}
	err := r.queries.InsertAdminAuditLog(ctx, InsertAdminAuditLogParams{
		ActorAdminID: actorAdminID,
		TargetUserID: targetUserID,
		Action:       action,
		BeforeState:  beforeJSON,
		AfterState:   afterJSON,
		Reason:       reason,
	})
	if err != nil {
		return persistenceError(err)
	}
	return nil
}

// adminAdjustmentKey scopes a client idempotency key to the target account while keeping the
// adj1: namespace prefix so per-user advisory locks serialize every conflicting write.
func adminAdjustmentKey(targetUserID uuid.UUID, idempotencyKey string) string {
	return "adj1:" + targetUserID.String() + ":" + idempotencyKey
}
