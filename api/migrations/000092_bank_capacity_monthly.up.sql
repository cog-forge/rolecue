-- Question Bank capacity becomes a monthly purchase: one coin buys 100 more active questions for 30 days.
-- A block starts at once, or after the running one when the recruiter renews early. When a block expires and
-- the bank is over its limit, the recruiter is warned for 14 days; then the newest questions over the limit are
-- archived, and 30 days later the ones still archived for this reason are deleted.
-- The permanent blocks sold before this migration existed only in development data, so they are removed.
DELETE FROM public.bank_capacity_purchases;

ALTER TABLE public.bank_capacity_purchases
    ADD COLUMN starts_at   timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN expires_at  timestamptz NOT NULL,
    ADD COLUMN enforced_at timestamptz,
    ADD CONSTRAINT bank_capacity_purchases_period_chk CHECK (expires_at > starts_at);
CREATE INDEX bank_capacity_purchases_unenforced_idx
    ON public.bank_capacity_purchases (expires_at) WHERE enforced_at IS NULL;

ALTER TABLE public.reusable_questions ADD COLUMN capacity_archived_at timestamptz;
CREATE INDEX reusable_questions_capacity_archived_idx
    ON public.reusable_questions (capacity_archived_at) WHERE capacity_archived_at IS NOT NULL;

-- A restored question is no longer waiting for deletion, whichever writer restored it.
CREATE OR REPLACE FUNCTION public.reusable_questions_archive_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.is_active AND NOT NEW.is_active THEN
        NEW.archived_at := now();
    ELSIF NOT OLD.is_active AND NEW.is_active THEN
        NEW.archived_at := NULL; NEW.archived_by := NULL; NEW.archive_reason := NULL; NEW.archive_note := NULL;
        NEW.capacity_archived_at := NULL;
    END IF;
    RETURN NEW;
END $$;

-- Only a block inside its period adds to the limit.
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
           THEN COALESCE((SELECT sum(b.questions)::int FROM public.bank_capacity_purchases b
                           WHERE b.owner_id = p_user AND b.starts_at <= now() AND b.expires_at > now()), 0)
           ELSE 0 END
$$;
