-- Question Bank capacity bought with interview coins: 100 extra active questions per coin, kept for good.
-- Each purchase is one row; the account's purchased capacity is the sum of its rows and is added on top of the
-- limit the entitlement chain gives (account override -> account config -> plan -> system default).
-- idempotency_key makes a repeated click or a retried request one purchase, never two charges.
CREATE TABLE public.bank_capacity_purchases (
    id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        uuid        NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    coins           integer     NOT NULL CONSTRAINT bank_capacity_purchases_coins_chk CHECK (coins > 0),
    questions       integer     NOT NULL CONSTRAINT bank_capacity_purchases_questions_chk CHECK (questions > 0),
    idempotency_key text        NOT NULL CONSTRAINT bank_capacity_purchases_key_chk CHECK (char_length(idempotency_key) BETWEEN 8 AND 80),
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bank_capacity_purchases_owner_key UNIQUE (owner_id, idempotency_key)
);
CREATE INDEX bank_capacity_purchases_owner_idx ON public.bank_capacity_purchases (owner_id, created_at DESC);

-- The limit the SQL callers read now includes what the account bought.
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
