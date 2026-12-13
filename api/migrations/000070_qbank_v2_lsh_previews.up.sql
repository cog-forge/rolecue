-- MinHash LSH candidate index (spec §5.4), preview snapshots and idempotent confirm (§5.6).
--
-- A question's 16 band-bucket hashes live in their own table, not on the question row: signing is then an insert
-- into a small table instead of a rewrite of the wide question row and its five indexes (benchmarked: about 650
-- signed rows/s when stored on the row, see §5.13). The owner id is mixed into every bucket value, so one global
-- GIN index answers "which of MY questions share a bucket" with no per-owner partition.
CREATE TABLE public.reusable_question_signatures (
    question_id uuid PRIMARY KEY REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    owner_id    uuid NOT NULL,
    buckets     bigint[] NOT NULL   -- empty for questions too short for LSH
);
CREATE INDEX idx_reusable_question_signatures_buckets ON public.reusable_question_signatures USING GIN (buckets) WITH (fastupdate = off);

-- Work queue of questions waiting for a signature (new, edited, restored, or existing before this migration).
CREATE TABLE public.reusable_question_sign_queue (
    question_id uuid PRIMARY KEY REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    owner_id    uuid NOT NULL
);
CREATE INDEX idx_reusable_question_sign_queue_owner ON public.reusable_question_sign_queue (owner_id);

CREATE FUNCTION public.reusable_questions_enqueue_signature() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.is_active THEN
            INSERT INTO public.reusable_question_sign_queue (question_id, owner_id) VALUES (NEW.id, NEW.owner_id) ON CONFLICT DO NOTHING;
        END IF;
    ELSIF NEW.search_tokens IS DISTINCT FROM OLD.search_tokens THEN
        DELETE FROM public.reusable_question_signatures WHERE question_id = NEW.id;
        IF NEW.is_active THEN
            INSERT INTO public.reusable_question_sign_queue (question_id, owner_id) VALUES (NEW.id, NEW.owner_id) ON CONFLICT DO NOTHING;
        END IF;
    ELSIF NEW.is_active AND NOT OLD.is_active
          AND NOT EXISTS (SELECT 1 FROM public.reusable_question_signatures WHERE question_id = NEW.id) THEN
        INSERT INTO public.reusable_question_sign_queue (question_id, owner_id) VALUES (NEW.id, NEW.owner_id) ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER reusable_questions_enqueue_signature
    AFTER INSERT OR UPDATE OF search_tokens, is_active ON public.reusable_questions
    FOR EACH ROW EXECUTE FUNCTION public.reusable_questions_enqueue_signature();

-- Everything that exists today is signed in the background after deploy.
INSERT INTO public.reusable_question_sign_queue (question_id, owner_id)
SELECT id, owner_id FROM public.reusable_questions WHERE is_active;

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
