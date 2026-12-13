-- Managed labels (spec §3.1). `slug` is the stable identity (it is also what the legacy `tags` mirror stores),
-- `name` is display-only, so a rename never rewrites a question.

CREATE TABLE public.bank_labels (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    uuid REFERENCES public.users(id) ON DELETE CASCADE, -- NULL = system label (Admin)
    name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 32),
    slug        text NOT NULL CHECK (char_length(slug) BETWEEN 1 AND 32),
    color       text NOT NULL DEFAULT 'gray' CHECK (color IN ('gray','red','orange','yellow','green','teal','blue','purple','pink')),
    description text CHECK (description IS NULL OR char_length(description) <= 200),
    archived_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bank_labels_owner_slug_key ON public.bank_labels (owner_id, slug) WHERE owner_id IS NOT NULL;
CREATE UNIQUE INDEX bank_labels_system_slug_key ON public.bank_labels (slug) WHERE owner_id IS NULL;

CREATE TABLE public.reusable_question_labels (
    question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    label_id    uuid NOT NULL REFERENCES public.bank_labels(id) ON DELETE CASCADE,
    PRIMARY KEY (question_id, label_id)
);
CREATE INDEX reusable_question_labels_label_idx ON public.reusable_question_labels (label_id, question_id);

-- The `tags` column stays as a mirror for one release (import dialog, legacy list filter). This trigger keeps the
-- join table in step with every writer of `tags`, so no code path can leave them apart.
CREATE FUNCTION public.reusable_questions_sync_labels() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.tags IS NOT DISTINCT FROM OLD.tags THEN RETURN NULL; END IF;

    INSERT INTO public.bank_labels (owner_id, name, slug)
    SELECT NEW.owner_id, t, t
    FROM unnest(NEW.tags) AS t
    WHERE NOT EXISTS (
        SELECT 1 FROM public.bank_labels l
        WHERE l.slug = t AND (l.owner_id = NEW.owner_id OR l.owner_id IS NULL)
    )
    ON CONFLICT DO NOTHING;

    DELETE FROM public.reusable_question_labels rql
    WHERE rql.question_id = NEW.id
      AND NOT EXISTS (
          SELECT 1 FROM public.bank_labels l
          WHERE l.id = rql.label_id AND l.slug = ANY (NEW.tags) AND (l.owner_id = NEW.owner_id OR l.owner_id IS NULL)
      );

    INSERT INTO public.reusable_question_labels (question_id, label_id)
    SELECT DISTINCT ON (l.slug) NEW.id, l.id
    FROM public.bank_labels l
    WHERE l.slug = ANY (NEW.tags) AND (l.owner_id = NEW.owner_id OR l.owner_id IS NULL)
    ORDER BY l.slug, (l.owner_id IS NULL)
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;

CREATE TRIGGER reusable_questions_sync_labels
    AFTER INSERT OR UPDATE OF tags ON public.reusable_questions
    FOR EACH ROW EXECUTE FUNCTION public.reusable_questions_sync_labels();

-- Backfill from the existing tags.
INSERT INTO public.bank_labels (owner_id, name, slug)
SELECT DISTINCT rq.owner_id, t, t FROM public.reusable_questions rq, unnest(rq.tags) AS t
ON CONFLICT DO NOTHING;
INSERT INTO public.reusable_question_labels (question_id, label_id)
SELECT rq.id, l.id FROM public.reusable_questions rq
JOIN LATERAL unnest(rq.tags) AS t ON true
JOIN public.bank_labels l ON l.owner_id = rq.owner_id AND l.slug = t
ON CONFLICT DO NOTHING;
