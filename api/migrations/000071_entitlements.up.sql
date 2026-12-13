-- SaaS entitlements (spec §6): system default -> plan -> account override, each with a source.

CREATE TABLE public.entitlement_definitions (
    key            text PRIMARY KEY,
    value_type     text NOT NULL CHECK (value_type IN ('int','bool')),
    min_value      integer,
    max_value      integer,
    system_default jsonb NOT NULL,
    description    text NOT NULL
);

CREATE TABLE public.plan_entitlements (
    plan_tier text NOT NULL CHECK (plan_tier IN ('starter','growth','enterprise','scholarship','vip')),
    key       text NOT NULL REFERENCES public.entitlement_definitions(key) ON DELETE CASCADE,
    value     jsonb NOT NULL,
    PRIMARY KEY (plan_tier, key)
);

CREATE TABLE public.account_entitlement_overrides (
    user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    key        text NOT NULL REFERENCES public.entitlement_definitions(key) ON DELETE CASCADE,
    value      jsonb NOT NULL,
    reason     text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 300),
    expires_at timestamptz,
    set_by     uuid NOT NULL REFERENCES public.users(id),
    set_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

INSERT INTO public.entitlement_definitions (key, value_type, min_value, max_value, system_default, description) VALUES
 ('qbank.max_active_questions',   'int',  0, 100000, '100', 'Active questions a recruiter can keep in the Question Bank'),
 ('qbank.max_custom_labels',      'int',  0, 10000,  '50',  'Labels a recruiter can create'),
 ('qbank.max_labels_per_question','int',  1, 50,     '10',  'Labels on one question'),
 ('qbank.max_custom_fields',      'int',  0, 100,    '0',   'Custom fields a recruiter can define'),
 ('qbank.max_saved_filters',      'int',  0, 1000,   '5',   'Saved filters a recruiter can keep'),
 ('qbank.max_bulk_items',         'int',  1, 100,    '50',  'Questions in one bulk save or bulk action'),
 ('qbank.semantic_dedup_enabled', 'bool', NULL, NULL,'false','AI paraphrase check when saving to the bank'),
 ('qbank.archive_retention_days', 'int',  0, 3650,   '0',   'Days archived questions are kept (0 = forever)');

INSERT INTO public.plan_entitlements (plan_tier, key, value) VALUES
 ('starter','qbank.max_active_questions','100'),('starter','qbank.max_custom_labels','50'),('starter','qbank.max_labels_per_question','10'),
 ('starter','qbank.max_custom_fields','0'),('starter','qbank.max_saved_filters','5'),('starter','qbank.max_bulk_items','50'),
 ('starter','qbank.semantic_dedup_enabled','false'),('starter','qbank.archive_retention_days','180'),
 ('growth','qbank.max_active_questions','1000'),('growth','qbank.max_custom_labels','300'),('growth','qbank.max_labels_per_question','15'),
 ('growth','qbank.max_custom_fields','5'),('growth','qbank.max_saved_filters','30'),('growth','qbank.max_bulk_items','50'),
 ('growth','qbank.semantic_dedup_enabled','true'),('growth','qbank.archive_retention_days','0'),
 ('enterprise','qbank.max_active_questions','10000'),('enterprise','qbank.max_custom_labels','2000'),('enterprise','qbank.max_labels_per_question','25'),
 ('enterprise','qbank.max_custom_fields','30'),('enterprise','qbank.max_saved_filters','200'),('enterprise','qbank.max_bulk_items','100'),
 ('enterprise','qbank.semantic_dedup_enabled','true'),('enterprise','qbank.archive_retention_days','0');

-- One resolver for SQL callers (capacity checks under the owner lock) so the Go service and the legacy
-- repository can never disagree about a limit. Order: account override -> legacy account config (kept for one
-- release) -> plan -> system default. The system default of the question limit is still business_settings,
-- so the existing Admin setting keeps working.
CREATE FUNCTION public.resolve_entitlement_int(p_user uuid, p_key text, p_fallback integer) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT COALESCE(
        (SELECT (o.value #>> '{}')::int FROM public.account_entitlement_overrides o
          WHERE o.user_id = p_user AND o.key = p_key AND (o.expires_at IS NULL OR o.expires_at > now())),
        CASE WHEN p_key = 'qbank.max_active_questions'
             THEN (SELECT uc.question_bank_limit FROM public.user_configs uc WHERE uc.user_id = p_user) END,
        (SELECT (pe.value #>> '{}')::int FROM public.plan_entitlements pe
          JOIN public.user_configs uc ON uc.plan_tier = pe.plan_tier
          WHERE uc.user_id = p_user AND pe.key = p_key),
        CASE WHEN p_key = 'qbank.max_active_questions'
             THEN (SELECT reusable_question_bank_limit FROM public.business_settings ORDER BY version DESC LIMIT 1) END,
        (SELECT (d.system_default #>> '{}')::int FROM public.entitlement_definitions d WHERE d.key = p_key),
        p_fallback)
$$;

-- Entitlement changes are Admin mutations too (spec §6.3): old value, new value and reason are audited.
ALTER TABLE public.admin_audit_logs DROP CONSTRAINT admin_audit_logs_action_check;
ALTER TABLE public.admin_audit_logs ADD CONSTRAINT admin_audit_logs_action_check
    CHECK (action IN ('wallet_adjust', 'user_config_update', 'entitlement_override', 'entitlement_plan_update', 'entitlement_default_update'));
