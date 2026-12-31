-- name: ListManagedAccounts :one
WITH sys_defaults AS (
 SELECT
   coalesce((SELECT bs.reusable_question_bank_limit FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 100)::int AS reusable_question_bank_limit,
   coalesce((SELECT bs.max_active_job_postings FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 20)::int AS max_active_job_postings,
   coalesce((SELECT bs.interview_slot_price_coins FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 20)::int AS interview_slot_price_coins,
   coalesce((SELECT bs.practice_price_coins FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 5)::int AS practice_price_coins,
   coalesce((SELECT bs.daily_ai_actions_limit FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 100)::int AS daily_ai_actions_limit
), matching AS (
 SELECT
   u.id, u.name, u.email, u.image, coalesce(u.role, 'candidate')::text AS role,
   u.email_verified, coalesce(u.is_locked, false)::boolean AS is_locked,
   u.lock_reason, u.lock_expires_at, u.created_at, u.updated_at,
   coalesce(w.balance, 0)::int AS coin_balance,
   (SELECT count(*)::bigint FROM public.reusable_questions rq WHERE rq.owner_id = u.id AND rq.is_active = true) AS question_bank_active_count,
   public.resolve_entitlement_int(u.id, 'qbank.max_active_questions', sd.reusable_question_bank_limit)::int AS question_bank_limit,
   uc.question_bank_limit AS question_bank_custom_limit,
   sd.reusable_question_bank_limit AS question_bank_default_limit,
   (SELECT count(*)::bigint FROM public.job_postings jp WHERE jp.recruiter_id = u.id AND jp.status <> 'closed') AS active_job_postings_count,
   coalesce(uc.max_active_job_postings, sd.max_active_job_postings)::int AS max_active_job_postings_limit,
   uc.max_active_job_postings AS max_active_job_postings_custom,
   sd.max_active_job_postings AS max_active_job_postings_default,
   coalesce(uc.interview_slot_price_coins, sd.interview_slot_price_coins)::int AS interview_slot_price_coins,
   uc.interview_slot_price_coins AS interview_slot_price_custom,
   sd.interview_slot_price_coins AS interview_slot_price_default,
   coalesce(uc.practice_price_coins, sd.practice_price_coins)::int AS practice_price_coins,
   uc.practice_price_coins AS practice_price_custom,
   sd.practice_price_coins AS practice_price_default,
   coalesce(uc.daily_ai_actions_limit, sd.daily_ai_actions_limit)::int AS daily_ai_actions_limit,
   uc.daily_ai_actions_limit AS daily_ai_actions_custom,
   sd.daily_ai_actions_limit AS daily_ai_actions_default,
   uc.plan_tier,
   -- feature_flags also holds the recruiter's question-bank prefs and pinned fields (objects/arrays).
   -- Admins only manage the boolean flags, so only those are returned.
   (SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb) FROM jsonb_each(coalesce(uc.feature_flags, '{}'::jsonb)) f WHERE jsonb_typeof(f.value) = 'boolean') AS feature_flags,
   (uc.question_bank_limit IS NOT NULL
    OR uc.max_active_job_postings IS NOT NULL
    OR uc.interview_slot_price_coins IS NOT NULL
    OR uc.practice_price_coins IS NOT NULL
    OR uc.daily_ai_actions_limit IS NOT NULL
    OR uc.plan_tier IS NOT NULL
    OR (SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb) FROM jsonb_each(coalesce(uc.feature_flags, '{}'::jsonb)) f WHERE jsonb_typeof(f.value) = 'boolean') <> '{}'::jsonb)::boolean AS has_custom_config
 FROM public.users u
 CROSS JOIN sys_defaults sd
 LEFT JOIN public.wallets w ON w.user_id = u.id
 LEFT JOIN public.user_configs uc ON uc.user_id = u.id
 WHERE (sqlc.arg(search)::text = '' OR u.name ILIKE sqlc.arg(pattern)::text OR u.email ILIKE sqlc.arg(pattern)::text)
   AND (sqlc.arg(role_filter)::text = '' OR coalesce(u.role, 'candidate') = sqlc.arg(role_filter)::text)
   AND (
     (sqlc.arg(status_filter)::text = '' AND (NOT sqlc.arg(locked_only)::boolean OR
       (u.is_locked = true AND (u.lock_expires_at IS NULL OR u.lock_expires_at > sqlc.arg(now)::timestamptz))))
     OR (sqlc.arg(status_filter)::text = 'locked' AND
       (u.is_locked = true AND (u.lock_expires_at IS NULL OR u.lock_expires_at > sqlc.arg(now)::timestamptz)))
     OR (sqlc.arg(status_filter)::text = 'active' AND
       NOT (u.is_locked = true AND (u.lock_expires_at IS NULL OR u.lock_expires_at > sqlc.arg(now)::timestamptz)))
   )
), page AS (
 SELECT * FROM matching ORDER BY created_at DESC, id DESC LIMIT sqlc.arg(page_limit)::int OFFSET sqlc.arg(page_offset)::bigint
)
SELECT (SELECT count(*) FROM matching) AS total,
 coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY created_at DESC, id DESC) FROM page), '[]'::jsonb)::jsonb AS users;

-- name: GetManagedAccount :one
WITH sys_defaults AS (
 SELECT
   coalesce((SELECT bs.reusable_question_bank_limit FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 100)::int AS reusable_question_bank_limit,
   coalesce((SELECT bs.max_active_job_postings FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 20)::int AS max_active_job_postings,
   coalesce((SELECT bs.interview_slot_price_coins FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 20)::int AS interview_slot_price_coins,
   coalesce((SELECT bs.practice_price_coins FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 5)::int AS practice_price_coins,
   coalesce((SELECT bs.daily_ai_actions_limit FROM public.business_settings bs ORDER BY bs.version DESC LIMIT 1), 100)::int AS daily_ai_actions_limit
)
SELECT to_jsonb(account) FROM (
 SELECT
   u.id, u.name, u.email, u.image, coalesce(u.role, 'candidate')::text AS role,
   u.email_verified, coalesce(u.is_locked, false)::boolean AS is_locked,
   u.lock_reason, u.lock_expires_at, u.created_at, u.updated_at,
   coalesce(w.balance, 0)::int AS coin_balance,
   (SELECT count(*)::bigint FROM public.reusable_questions rq WHERE rq.owner_id = u.id AND rq.is_active = true) AS question_bank_active_count,
   public.resolve_entitlement_int(u.id, 'qbank.max_active_questions', sd.reusable_question_bank_limit)::int AS question_bank_limit,
   uc.question_bank_limit AS question_bank_custom_limit,
   sd.reusable_question_bank_limit AS question_bank_default_limit,
   (SELECT count(*)::bigint FROM public.job_postings jp WHERE jp.recruiter_id = u.id AND jp.status <> 'closed') AS active_job_postings_count,
   coalesce(uc.max_active_job_postings, sd.max_active_job_postings)::int AS max_active_job_postings_limit,
   uc.max_active_job_postings AS max_active_job_postings_custom,
   sd.max_active_job_postings AS max_active_job_postings_default,
   coalesce(uc.interview_slot_price_coins, sd.interview_slot_price_coins)::int AS interview_slot_price_coins,
   uc.interview_slot_price_coins AS interview_slot_price_custom,
   sd.interview_slot_price_coins AS interview_slot_price_default,
   coalesce(uc.practice_price_coins, sd.practice_price_coins)::int AS practice_price_coins,
   uc.practice_price_coins AS practice_price_custom,
   sd.practice_price_coins AS practice_price_default,
   coalesce(uc.daily_ai_actions_limit, sd.daily_ai_actions_limit)::int AS daily_ai_actions_limit,
   uc.daily_ai_actions_limit AS daily_ai_actions_custom,
   sd.daily_ai_actions_limit AS daily_ai_actions_default,
   uc.plan_tier,
   -- feature_flags also holds the recruiter's question-bank prefs and pinned fields (objects/arrays).
   -- Admins only manage the boolean flags, so only those are returned.
   (SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb) FROM jsonb_each(coalesce(uc.feature_flags, '{}'::jsonb)) f WHERE jsonb_typeof(f.value) = 'boolean') AS feature_flags,
   (uc.question_bank_limit IS NOT NULL
    OR uc.max_active_job_postings IS NOT NULL
    OR uc.interview_slot_price_coins IS NOT NULL
    OR uc.practice_price_coins IS NOT NULL
    OR uc.daily_ai_actions_limit IS NOT NULL
    OR uc.plan_tier IS NOT NULL
    OR (SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb) FROM jsonb_each(coalesce(uc.feature_flags, '{}'::jsonb)) f WHERE jsonb_typeof(f.value) = 'boolean') <> '{}'::jsonb)::boolean AS has_custom_config
 FROM public.users u
 CROSS JOIN sys_defaults sd
 LEFT JOIN public.wallets w ON w.user_id = u.id
 LEFT JOIN public.user_configs uc ON uc.user_id = u.id
 WHERE u.id = @id
) AS account;

-- name: AcquireAccountRequestLock :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(user_id)::text, 0));

-- name: UpsertUserConfig :exec
INSERT INTO public.user_configs (
    user_id, question_bank_limit, max_active_job_postings,
    interview_slot_price_coins, practice_price_coins, daily_ai_actions_limit,
    plan_tier, feature_flags,
    updated_by, updated_at
)
VALUES (
    @user_id::uuid,
    sqlc.narg('question_bank_limit')::int,
    sqlc.narg('max_active_job_postings')::int,
    sqlc.narg('interview_slot_price_coins')::int,
    sqlc.narg('practice_price_coins')::int,
    sqlc.narg('daily_ai_actions_limit')::int,
    sqlc.narg('plan_tier')::text,
    @feature_flags::jsonb,
    @updated_by::uuid,
    now()
)
ON CONFLICT (user_id) DO UPDATE
SET question_bank_limit = EXCLUDED.question_bank_limit,
    max_active_job_postings = EXCLUDED.max_active_job_postings,
    interview_slot_price_coins = EXCLUDED.interview_slot_price_coins,
    practice_price_coins = EXCLUDED.practice_price_coins,
    daily_ai_actions_limit = EXCLUDED.daily_ai_actions_limit,
    plan_tier = EXCLUDED.plan_tier,
    -- Keep the non-boolean keys (question-bank prefs, pinned fields); the admin form owns only the boolean flags.
    feature_flags = coalesce((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(public.user_configs.feature_flags) e WHERE jsonb_typeof(e.value) <> 'boolean'), '{}'::jsonb)
      || EXCLUDED.feature_flags,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

-- name: InsertAdminAuditLog :exec
INSERT INTO public.admin_audit_logs (
    actor_admin_id, target_user_id, action, delta_amount,
    before_state, after_state, reason, transaction_id, idempotency_key
) VALUES (
    @actor_admin_id::uuid, @target_user_id::uuid, @action::text, sqlc.narg('delta_amount')::int,
    @before_state::jsonb, @after_state::jsonb, @reason::text, sqlc.narg('transaction_id')::uuid, sqlc.narg('idempotency_key')::text
);

-- name: FindAdminAuditByKey :one
SELECT id, target_user_id, delta_amount, transaction_id
FROM public.admin_audit_logs
WHERE idempotency_key = @idempotency_key::text;

-- name: ListAdminAuditLogsByUser :many
SELECT
    l.id, l.actor_admin_id,
    coalesce(u.name, u.email, 'Admin')::text AS actor_admin_name,
    l.target_user_id, l.action, l.delta_amount,
    l.before_state, l.after_state, l.reason,
    l.transaction_id, l.created_at
FROM public.admin_audit_logs l
LEFT JOIN public.users u ON u.id = l.actor_admin_id
WHERE l.target_user_id = @target_user_id::uuid
ORDER BY l.created_at DESC
LIMIT 50;

-- name: QuotaHistory :many
SELECT id, quota_key, previous, requested, reason, created_at, status, approved, note
FROM public.quota_requests WHERE user_id = @user_id
ORDER BY (status='pending') DESC, created_at DESC LIMIT 30;

-- name: PendingQuotas :many
SELECT r.id, r.quota_key, r.requested, r.reason, r.created_at, u.email,
 CASE WHEN r.quota_key='max_active_job_postings'
 THEN coalesce(c.max_active_job_postings, s.max_active_job_postings,20)
 ELSE coalesce(c.daily_ai_actions_limit,s.daily_ai_actions_limit,100) END::int AS current_value
FROM public.quota_requests r JOIN public.users u ON u.id=r.user_id
LEFT JOIN public.user_configs c ON c.user_id=r.user_id
LEFT JOIN (SELECT * FROM public.business_settings ORDER BY version DESC LIMIT 1) s ON true
WHERE r.status='pending' ORDER BY r.created_at LIMIT 100;
