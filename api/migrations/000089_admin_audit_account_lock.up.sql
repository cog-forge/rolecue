-- Locking and unlocking an account is a high-risk Admin action: it ends a person's access. It is audited
-- like a wallet adjustment or a config change (who, when, the account, the reason), on the same table.
BEGIN;

ALTER TABLE public.admin_audit_logs DROP CONSTRAINT admin_audit_logs_action_check;
ALTER TABLE public.admin_audit_logs ADD CONSTRAINT admin_audit_logs_action_check
    CHECK (action IN ('wallet_adjust', 'user_config_update', 'entitlement_override', 'entitlement_plan_update',
                      'entitlement_default_update', 'account_lock', 'account_unlock'));

COMMIT;
