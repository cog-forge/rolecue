CREATE OR REPLACE FUNCTION public.resolve_entitlement_int(p_user uuid, p_key text, p_fallback integer) RETURNS integer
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
    + CASE WHEN p_key = 'qbank.max_active_questions'
           THEN COALESCE((SELECT sum(b.questions)::int FROM public.bank_capacity_purchases b WHERE b.owner_id = p_user), 0)
           ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION public.reusable_questions_archive_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.is_active AND NOT NEW.is_active THEN
        NEW.archived_at := now();
    ELSIF NOT OLD.is_active AND NEW.is_active THEN
        NEW.archived_at := NULL; NEW.archived_by := NULL; NEW.archive_reason := NULL; NEW.archive_note := NULL;
    END IF;
    RETURN NEW;
END $$;

DROP INDEX public.reusable_questions_capacity_archived_idx;
ALTER TABLE public.reusable_questions DROP COLUMN capacity_archived_at;
DROP INDEX public.bank_capacity_purchases_unenforced_idx;
ALTER TABLE public.bank_capacity_purchases
    DROP CONSTRAINT bank_capacity_purchases_period_chk,
    DROP COLUMN starts_at, DROP COLUMN expires_at, DROP COLUMN enforced_at;
