-- Custom fields were off on the starter plan (limit 0), so "New field" failed with a plan-limit error for
-- most accounts. Give every plan a working allowance; Admins can still override per account.
UPDATE public.entitlement_definitions SET system_default = '5'
 WHERE key = 'qbank.max_custom_fields' AND system_default = '0';
UPDATE public.plan_entitlements SET value = '5'
 WHERE key = 'qbank.max_custom_fields' AND plan_tier = 'starter' AND value = '0';
UPDATE public.plan_entitlements SET value = '15'
 WHERE key = 'qbank.max_custom_fields' AND plan_tier = 'growth' AND value = '5';
UPDATE public.plan_entitlements SET value = '50'
 WHERE key = 'qbank.max_custom_fields' AND plan_tier = 'enterprise' AND value = '30';
