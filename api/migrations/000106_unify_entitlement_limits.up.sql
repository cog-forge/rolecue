-- Remove plan_entitlements from SQL entitlement resolution so all accounts share unified global limits
-- (matching Go qbank2/entitlements.go) and clear any legacy plan_tier assignments.
CREATE OR REPLACE FUNCTION public.resolve_entitlement_int(p_user uuid, p_key text, p_fallback integer) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT COALESCE(
        (SELECT (o.value #>> '{}')::int FROM public.account_entitlement_overrides o
          WHERE o.user_id = p_user AND o.key = p_key AND (o.expires_at IS NULL OR o.expires_at > now())),
        CASE WHEN p_key = 'qbank.max_active_questions'
             THEN (SELECT uc.question_bank_limit FROM public.user_configs uc WHERE uc.user_id = p_user) END,
        CASE WHEN p_key = 'qbank.max_active_questions'
             THEN (SELECT reusable_question_bank_limit FROM public.business_settings ORDER BY version DESC LIMIT 1) END,
        (SELECT (d.system_default #>> '{}')::int FROM public.entitlement_definitions d WHERE d.key = p_key),
        p_fallback)
    + CASE WHEN p_key = 'qbank.max_active_questions'
           THEN COALESCE((SELECT sum(b.questions)::int FROM public.bank_capacity_purchases b
                           WHERE b.owner_id = p_user AND b.starts_at <= now() AND b.expires_at > now()), 0)
           ELSE 0 END
$$;

UPDATE public.user_configs SET plan_tier = NULL WHERE plan_tier IS NOT NULL;
