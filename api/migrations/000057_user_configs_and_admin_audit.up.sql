-- Per-user SaaS configuration overrides (kept separate from Better Auth's public.users table).
CREATE TABLE IF NOT EXISTS public.user_configs (
    user_id             UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    question_bank_limit INT NULL CHECK (
        question_bank_limit IS NULL OR (question_bank_limit >= 1 AND question_bank_limit <= 50000)
    ),
    updated_by          UUID NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Durable, append-only audit log for sensitive SaaS Admin mutations (wallet adjustments & quota changes).
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_admin_id  UUID NOT NULL,
    target_user_id  UUID NOT NULL,
    action          TEXT NOT NULL CHECK (action IN ('wallet_adjust', 'user_config_update')),
    delta_amount    INT NULL,
    before_state    JSONB NOT NULL DEFAULT '{}'::jsonb,
    after_state     JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason          TEXT NOT NULL DEFAULT '',
    transaction_id  UUID NULL,
    idempotency_key TEXT NULL UNIQUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target_created
    ON public.admin_audit_logs (target_user_id, created_at DESC);
