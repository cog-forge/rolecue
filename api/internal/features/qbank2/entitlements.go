package qbank2

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Entitlement sources, in resolution order (spec §6.1).
const (
	SourceOverride      = "override"
	SourceAccountConfig = "account_config"
	SourcePlan          = "plan"
	SourceSystem        = "system"
	SourceFallback      = "fallback"
)

const (
	KeyMaxActive        = "qbank.max_active_questions"
	KeyMaxLabels        = "qbank.max_custom_labels"
	KeyMaxLabelsPerQ    = "qbank.max_labels_per_question"
	KeyMaxCustomFields  = "qbank.max_custom_fields"
	KeyMaxSavedFilters  = "qbank.max_saved_filters"
	KeyMaxBulkItems     = "qbank.max_bulk_items"
	KeySemanticDedup    = "qbank.semantic_dedup_enabled"
	KeyArchiveRetention = "qbank.archive_retention_days"

	entitlementCacheTTL = 60 * time.Second
)

// Definition describes one entitlement key.
type Definition struct {
	Key           string `json:"key"`
	ValueType     string `json:"value_type" enums:"int,bool"`
	MinValue      *int32 `json:"min_value"`
	MaxValue      *int32 `json:"max_value"`
	SystemDefault any    `json:"system_default"`
	Description   string `json:"description"`
}

type resolved struct {
	value   any
	source  string
	expires *time.Time
	// purchased is the part of value bought with coins (only the active-question limit has one).
	purchased int64
}

type cacheEntry struct {
	at     time.Time
	values map[string]resolved
}

// Entitlements resolves effective limits: account override, legacy account config, plan, system default.
type Entitlements struct {
	db    DB
	mu    sync.Mutex
	cache map[uuid.UUID]cacheEntry
}

// NewEntitlements builds a resolver over the pool.
func NewEntitlements(db DB) *Entitlements {
	return &Entitlements{db: db, cache: map[uuid.UUID]cacheEntry{}}
}

// Invalidate drops one user's cached values (called after any Admin write) or everyone's when id is Nil.
func (e *Entitlements) Invalidate(userID uuid.UUID) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if userID == uuid.Nil {
		e.cache = map[uuid.UUID]cacheEntry{}
		return
	}
	delete(e.cache, userID)
}

const resolveAllSQL = `
SELECT d.key, d.value_type, d.system_default,
  (SELECT o.value FROM public.account_entitlement_overrides o
    WHERE o.user_id = $1 AND o.key = d.key AND (o.expires_at IS NULL OR o.expires_at > now())) AS override_value,
  (SELECT o.expires_at FROM public.account_entitlement_overrides o
    WHERE o.user_id = $1 AND o.key = d.key AND (o.expires_at IS NULL OR o.expires_at > now())) AS override_expires,
  CASE WHEN d.key = 'qbank.max_active_questions'
       THEN (SELECT to_jsonb(uc.question_bank_limit) FROM public.user_configs uc WHERE uc.user_id = $1 AND uc.question_bank_limit IS NOT NULL) END AS account_config,
  (SELECT pe.value FROM public.plan_entitlements pe JOIN public.user_configs uc ON uc.plan_tier = pe.plan_tier
    WHERE uc.user_id = $1 AND pe.key = d.key) AS plan_value,
  CASE WHEN d.key = 'qbank.max_active_questions'
       THEN (SELECT to_jsonb(reusable_question_bank_limit) FROM public.business_settings ORDER BY version DESC LIMIT 1) END AS legacy_system
FROM public.entitlement_definitions d`

func decodeJSON(raw []byte) any {
	if raw == nil {
		return nil
	}
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return nil
	}
	if f, ok := v.(float64); ok {
		return int64(f)
	}
	return v
}

func (e *Entitlements) load(ctx context.Context, userID uuid.UUID) (map[string]resolved, error) {
	e.mu.Lock()
	if c, ok := e.cache[userID]; ok && time.Since(c.at) < entitlementCacheTTL {
		e.mu.Unlock()
		return c.values, nil
	}
	e.mu.Unlock()

	rows, err := e.db.Query(ctx, resolveAllSQL, userID)
	if err != nil {
		return nil, fmt.Errorf("resolve entitlements: %w", err)
	}
	defer rows.Close()
	out := map[string]resolved{}
	for rows.Next() {
		var (
			key, valueType                                         string
			sysDefault, override, accountCfg, planValue, legacySys []byte
			expires                                                *time.Time
		)
		if err := rows.Scan(&key, &valueType, &sysDefault, &override, &expires, &accountCfg, &planValue, &legacySys); err != nil {
			return nil, err
		}
		switch {
		case override != nil:
			out[key] = resolved{value: decodeJSON(override), source: SourceOverride, expires: expires}
		case accountCfg != nil:
			out[key] = resolved{value: decodeJSON(accountCfg), source: SourceAccountConfig, expires: nil}
		case planValue != nil:
			out[key] = resolved{value: decodeJSON(planValue), source: SourcePlan, expires: nil}
		case legacySys != nil:
			out[key] = resolved{value: decodeJSON(legacySys), source: SourceSystem, expires: nil}
		default:
			out[key] = resolved{value: decodeJSON(sysDefault), source: SourceSystem, expires: nil}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Capacity bought with coins sits on top of whatever the chain above gave.
	if base, ok := out[KeyMaxActive]; ok {
		var bought int64
		if err := e.db.QueryRow(ctx, `SELECT COALESCE(sum(questions), 0)::bigint FROM public.bank_capacity_purchases
			WHERE owner_id = $1 AND starts_at <= now() AND expires_at > now()`, userID).Scan(&bought); err != nil {
			return nil, fmt.Errorf("purchased capacity: %w", err)
		}
		if n, isInt := base.value.(int64); isInt && bought > 0 {
			base.value, base.purchased = n+bought, bought
			out[KeyMaxActive] = base
		}
	}
	e.mu.Lock()
	e.cache[userID] = cacheEntry{at: time.Now(), values: out}
	e.mu.Unlock()
	return out, nil
}

// Int returns the effective integer limit and its source.
func (e *Entitlements) Int(ctx context.Context, userID uuid.UUID, key string) (int64, string, error) {
	all, err := e.load(ctx, userID)
	if err != nil {
		return 0, "", err
	}
	r, ok := all[key]
	if !ok {
		return 0, SourceFallback, nil
	}
	n, _ := r.value.(int64)
	return n, r.source, nil
}

// Bool returns the effective boolean entitlement.
func (e *Entitlements) Bool(ctx context.Context, userID uuid.UUID, key string) (bool, string, error) {
	all, err := e.load(ctx, userID)
	if err != nil {
		return false, "", err
	}
	r, ok := all[key]
	if !ok {
		return false, SourceFallback, nil
	}
	b, _ := r.value.(bool)
	return b, r.source, nil
}

// Require returns ENTITLEMENT_LIMIT_REACHED when current >= limit.
func (e *Entitlements) Require(ctx context.Context, userID uuid.UUID, key string, current int64) error {
	limit, source, err := e.Int(ctx, userID, key)
	if err != nil {
		return err
	}
	if current >= limit {
		return apperror.New(apperror.CodeEntitlementLimitReached, "your plan limit for this feature has been reached").
			WithDetails(map[string]any{"key": key, "limit": limit, "usage": current, "source": source})
	}
	return nil
}

// List returns every question-bank entitlement of the user with source and usage.
func (e *Entitlements) List(ctx context.Context, userID uuid.UUID, usage func(key string) *int64) ([]Entitlement, error) {
	all, err := e.load(ctx, userID)
	if err != nil {
		return nil, err
	}
	defs, err := e.Definitions(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Entitlement, 0, len(defs))
	for _, d := range defs {
		r := all[d.Key]
		item := Entitlement{Key: d.Key, Value: r.value, Source: r.source, Description: d.Description, ExpiresAt: r.expires}
		if r.purchased > 0 {
			p := r.purchased
			item.Purchased = &p
		}
		if usage != nil {
			item.Usage = usage(d.Key)
		}
		out = append(out, item)
	}
	return out, nil
}

// Definitions lists entitlement definitions (system defaults come from business_settings for the question limit).
func (e *Entitlements) Definitions(ctx context.Context) ([]Definition, error) {
	rows, err := e.db.Query(ctx, `
		SELECT d.key, d.value_type, d.min_value, d.max_value,
		       CASE WHEN d.key = 'qbank.max_active_questions'
		            THEN COALESCE((SELECT to_jsonb(reusable_question_bank_limit) FROM public.business_settings ORDER BY version DESC LIMIT 1), d.system_default)
		            ELSE d.system_default END,
		       d.description
		FROM public.entitlement_definitions d ORDER BY d.key`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Definition
	for rows.Next() {
		var d Definition
		var raw []byte
		if err := rows.Scan(&d.Key, &d.ValueType, &d.MinValue, &d.MaxValue, &raw, &d.Description); err != nil {
			return nil, err
		}
		d.SystemDefault = decodeJSON(raw)
		out = append(out, d)
	}
	return out, rows.Err()
}

// validateValue checks a value against its definition and returns its JSON encoding.
func validateValue(d Definition, v any) ([]byte, error) {
	switch d.ValueType {
	case "bool":
		b, ok := v.(bool)
		if !ok {
			return nil, apperror.New(apperror.CodeValidation, d.Key+" must be true or false")
		}
		return json.Marshal(b)
	default:
		f, ok := v.(float64)
		if !ok || f != float64(int64(f)) {
			return nil, apperror.New(apperror.CodeValidation, d.Key+" must be a whole number")
		}
		n := int32(f)
		if d.MinValue != nil && n < *d.MinValue || d.MaxValue != nil && n > *d.MaxValue {
			return nil, apperror.New(apperror.CodeValidation, fmt.Sprintf("%s must be between %d and %d", d.Key, deref(d.MinValue), deref(d.MaxValue)))
		}
		return json.Marshal(n)
	}
}

func deref(p *int32) int32 {
	if p == nil {
		return 0
	}
	return *p
}

func (e *Entitlements) definition(ctx context.Context, key string) (Definition, error) {
	defs, err := e.Definitions(ctx)
	if err != nil {
		return Definition{}, err
	}
	for _, d := range defs {
		if d.Key == key {
			return d, nil
		}
	}
	return Definition{}, apperror.New(apperror.CodeValidation, "unknown entitlement key")
}

// PlanMatrix returns plan_tier -> key -> value for the admin matrix.
func (e *Entitlements) PlanMatrix(ctx context.Context) (map[string]map[string]any, error) {
	rows, err := e.db.Query(ctx, `SELECT plan_tier, key, value FROM public.plan_entitlements`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]map[string]any{"starter": {}, "growth": {}, "enterprise": {}, "scholarship": {}, "vip": {}}
	for rows.Next() {
		var tier, key string
		var raw []byte
		if err := rows.Scan(&tier, &key, &raw); err != nil {
			return nil, err
		}
		out[tier][key] = decodeJSON(raw)
	}
	return out, rows.Err()
}

var validTiers = map[string]struct{}{"starter": {}, "growth": {}, "enterprise": {}, "scholarship": {}, "vip": {}}

// SetPlanValue writes one cell of the plan matrix (nil value removes it, so the plan falls through to the system default).
func (e *Entitlements) SetPlanValue(ctx context.Context, adminID uuid.UUID, tier, key string, value any) error {
	if _, ok := validTiers[tier]; !ok {
		return apperror.New(apperror.CodeValidation, "unknown plan tier")
	}
	def, err := e.definition(ctx, key)
	if err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, e.db, func(tx pgx.Tx) error {
		var before []byte
		_ = tx.QueryRow(ctx, `SELECT value FROM public.plan_entitlements WHERE plan_tier=$1 AND key=$2`, tier, key).Scan(&before)
		var after []byte
		if value == nil {
			if _, err := tx.Exec(ctx, `DELETE FROM public.plan_entitlements WHERE plan_tier=$1 AND key=$2`, tier, key); err != nil {
				return err
			}
		} else {
			if after, err = validateValue(def, value); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO public.plan_entitlements (plan_tier, key, value) VALUES ($1,$2,$3)
				ON CONFLICT (plan_tier, key) DO UPDATE SET value = EXCLUDED.value`, tier, key, after); err != nil {
				return err
			}
		}
		return auditEntitlement(ctx, tx, adminID, adminID, "entitlement_plan_update", "plan "+tier+" "+key, before, after)
	})
	e.Invalidate(uuid.Nil)
	return err
}

// SetSystemDefault changes a definition's system default. The question limit default is the existing business setting.
func (e *Entitlements) SetSystemDefault(ctx context.Context, adminID uuid.UUID, key string, value any) error {
	if key == KeyMaxActive {
		return apperror.New(apperror.CodeValidation, "the question limit default is edited in Business settings")
	}
	def, err := e.definition(ctx, key)
	if err != nil {
		return err
	}
	raw, err := validateValue(def, value)
	if err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, e.db, func(tx pgx.Tx) error {
		before, _ := json.Marshal(def.SystemDefault)
		if _, err := tx.Exec(ctx, `UPDATE public.entitlement_definitions SET system_default=$2 WHERE key=$1`, key, raw); err != nil {
			return err
		}
		return auditEntitlement(ctx, tx, adminID, adminID, "entitlement_default_update", "system default "+key, before, raw)
	})
	e.Invalidate(uuid.Nil)
	return err
}

// SetOverride sets or (value nil) clears an account override with a reason and optional expiry.
func (e *Entitlements) SetOverride(ctx context.Context, adminID, userID uuid.UUID, key string, value any, reason string, expires *time.Time) error {
	def, err := e.definition(ctx, key)
	if err != nil {
		return err
	}
	if value != nil && (len(reason) < 3 || len(reason) > 300) {
		return apperror.New(apperror.CodeValidation, "reason must be 3 to 300 characters")
	}
	if expires != nil && !expires.After(time.Now()) {
		return apperror.New(apperror.CodeValidation, "expiry must be in the future")
	}
	err = pgx.BeginFunc(ctx, e.db, func(tx pgx.Tx) error {
		var before []byte
		_ = tx.QueryRow(ctx, `SELECT value FROM public.account_entitlement_overrides WHERE user_id=$1 AND key=$2`, userID, key).Scan(&before)
		var after []byte
		if value == nil {
			if _, err := tx.Exec(ctx, `DELETE FROM public.account_entitlement_overrides WHERE user_id=$1 AND key=$2`, userID, key); err != nil {
				return err
			}
		} else {
			if after, err = validateValue(def, value); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO public.account_entitlement_overrides (user_id, key, value, reason, expires_at, set_by)
				VALUES ($1,$2,$3,$4,$5,$6)
				ON CONFLICT (user_id, key) DO UPDATE SET value=EXCLUDED.value, reason=EXCLUDED.reason,
				  expires_at=EXCLUDED.expires_at, set_by=EXCLUDED.set_by, set_at=now()`,
				userID, key, after, reason, expires, adminID); err != nil {
				return err
			}
		}
		return auditEntitlement(ctx, tx, adminID, userID, "entitlement_override", reason, before, after)
	})
	e.Invalidate(userID)
	return err
}

func auditEntitlement(ctx context.Context, tx pgx.Tx, adminID, target uuid.UUID, action, reason string, before, after []byte) error {
	if before == nil {
		before = []byte("null")
	}
	if after == nil {
		after = []byte("null")
	}
	_, err := tx.Exec(ctx, `INSERT INTO public.admin_audit_logs (actor_admin_id, target_user_id, action, before_state, after_state, reason)
		VALUES ($1,$2,$3, jsonb_build_object('value',$4::jsonb), jsonb_build_object('value',$5::jsonb), $6)`,
		adminID, target, action, before, after, reason)
	return err
}

// AccountOverrides lists active and expired overrides of one account for the admin Limits tab.
type AccountOverride struct {
	Key       string     `json:"key"`
	Value     any        `json:"value"`
	Reason    string     `json:"reason"`
	ExpiresAt *time.Time `json:"expires_at"`
	SetAt     time.Time  `json:"set_at"`
}

// Overrides returns the stored overrides of an account.
func (e *Entitlements) Overrides(ctx context.Context, userID uuid.UUID) ([]AccountOverride, error) {
	rows, err := e.db.Query(ctx, `SELECT key, value, reason, expires_at, set_at FROM public.account_entitlement_overrides WHERE user_id=$1 ORDER BY key`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AccountOverride{}
	for rows.Next() {
		var o AccountOverride
		var raw []byte
		if err := rows.Scan(&o.Key, &raw, &o.Reason, &o.ExpiresAt, &o.SetAt); err != nil {
			return nil, err
		}
		o.Value = decodeJSON(raw)
		out = append(out, o)
	}
	return out, rows.Err()
}
