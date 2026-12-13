DELETE FROM public.admin_audit_logs WHERE action IN ('entitlement_override', 'entitlement_plan_update', 'entitlement_default_update');
ALTER TABLE public.admin_audit_logs DROP CONSTRAINT admin_audit_logs_action_check;
ALTER TABLE public.admin_audit_logs ADD CONSTRAINT admin_audit_logs_action_check CHECK (action IN ('wallet_adjust', 'user_config_update'));
DROP FUNCTION IF EXISTS public.resolve_entitlement_int(uuid, text, integer);
DROP TABLE IF EXISTS public.account_entitlement_overrides;
DROP TABLE IF EXISTS public.plan_entitlements;
DROP TABLE IF EXISTS public.entitlement_definitions;
