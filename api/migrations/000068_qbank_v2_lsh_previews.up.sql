-- MinHash LSH candidate index (spec §5.4), preview snapshots and idempotent confirm (§5.6).

ALTER TABLE public.reusable_questions ADD COLUMN minhash bigint[];

CREATE TABLE public.reusable_question_lsh (
    owner_id    uuid NOT NULL,
    band        smallint NOT NULL,
    bucket      bigint NOT NULL,
    question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    PRIMARY KEY (owner_id, band, bucket, question_id)
);
CREATE INDEX reusable_question_lsh_question_idx ON public.reusable_question_lsh (question_id);

-- A changed token set invalidates the signature; the service re-signs rows lazily before the next check,
-- so the index is correct for every writer without each one computing hashes.
CREATE FUNCTION public.reusable_questions_reset_minhash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.search_tokens IS DISTINCT FROM OLD.search_tokens THEN
        NEW.minhash := NULL;
        DELETE FROM public.reusable_question_lsh WHERE question_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER reusable_questions_reset_minhash
    BEFORE UPDATE OF search_tokens ON public.reusable_questions
    FOR EACH ROW EXECUTE FUNCTION public.reusable_questions_reset_minhash();

CREATE INDEX reusable_questions_unsigned_idx ON public.reusable_questions (owner_id) WHERE minhash IS NULL AND is_active;

CREATE TABLE public.bank_save_previews (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    posting_id      uuid NOT NULL,
    source_hashes   jsonb NOT NULL,   -- core_question_id -> sha256 of content + answer at preview time
    result          jsonb NOT NULL,
    semantic_status text NOT NULL DEFAULT 'skipped' CHECK (semantic_status IN ('pending','done','failed','skipped')),
    expires_at      timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_save_previews_expiry_idx ON public.bank_save_previews (expires_at);

CREATE TABLE public.bank_save_idempotency (
    owner_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    key        text NOT NULL CHECK (char_length(key) BETWEEN 8 AND 100),
    response   jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, key)
);
