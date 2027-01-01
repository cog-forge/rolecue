-- The deleted questions cannot be brought back.
ALTER TABLE public.reusable_questions DROP CONSTRAINT reusable_questions_never_archived;

INSERT INTO public.entitlement_definitions (key, value_type, min_value, max_value, system_default, description) VALUES
    ('qbank.archive_retention_days', 'int', 0, 3650, '0', 'Days archived questions are kept (0 = forever)');

INSERT INTO public.plan_entitlements (plan_tier, key, value) VALUES
    ('starter', 'qbank.archive_retention_days', '180'), ('growth', 'qbank.archive_retention_days', '0'),
    ('enterprise', 'qbank.archive_retention_days', '0');
