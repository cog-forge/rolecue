BEGIN;

DELETE FROM public.admin_audit_logs WHERE action IN ('account_lock', 'account_unlock');
ALTER TABLE public.admin_audit_logs DROP CONSTRAINT admin_audit_logs_action_check;
ALTER TABLE public.admin_audit_logs ADD CONSTRAINT admin_audit_logs_action_check
    CHECK (action IN ('wallet_adjust', 'user_config_update', 'entitlement_override', 'entitlement_plan_update', 'entitlement_default_update'));

COMMIT;
