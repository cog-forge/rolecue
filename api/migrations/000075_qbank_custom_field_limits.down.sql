UPDATE public.entitlement_definitions SET system_default = '0' WHERE key = 'qbank.max_custom_fields' AND system_default = '5';
UPDATE public.plan_entitlements SET value = '0' WHERE key = 'qbank.max_custom_fields' AND plan_tier = 'starter' AND value = '5';
UPDATE public.plan_entitlements SET value = '5' WHERE key = 'qbank.max_custom_fields' AND plan_tier = 'growth' AND value = '15';
UPDATE public.plan_entitlements SET value = '30' WHERE key = 'qbank.max_custom_fields' AND plan_tier = 'enterprise' AND value = '50';
