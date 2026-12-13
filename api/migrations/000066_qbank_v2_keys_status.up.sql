-- Question Bank 2.0 (spec/SPEC-question-bank-v2.md §2): human-readable keys, archive metadata and the
-- interview-specific work-item fields.

CREATE TABLE public.reusable_question_counters (
    owner_id    uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    next_number bigint NOT NULL DEFAULT 1
);

ALTER TABLE public.reusable_questions
    ADD COLUMN number              bigint,
    ADD COLUMN archived_at         timestamptz,
    ADD COLUMN archived_by         uuid REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN archive_reason      text CHECK (archive_reason IS NULL OR archive_reason IN ('outdated','too_easy','leaked','duplicate','other')),
    ADD COLUMN archive_note        text CHECK (archive_note IS NULL OR char_length(archive_note) <= 500),
    ADD COLUMN answer_time_seconds integer CHECK (answer_time_seconds IS NULL OR answer_time_seconds BETWEEN 30 AND 600),
    ADD COLUMN follow_up_probes    text[] NOT NULL DEFAULT '{}' CHECK (cardinality(follow_up_probes) <= 5),
    ADD COLUMN red_flags           text[] NOT NULL DEFAULT '{}' CHECK (cardinality(red_flags) <= 5),
    ADD COLUMN private_notes       text CHECK (private_notes IS NULL OR char_length(private_notes) <= 2000);

-- Backfill keys in creation order per owner, then seed the counters.
WITH numbered AS (
    SELECT id, row_number() OVER (PARTITION BY owner_id ORDER BY created_at, id) AS n
    FROM public.reusable_questions
)
UPDATE public.reusable_questions rq SET number = numbered.n FROM numbered WHERE numbered.id = rq.id;

INSERT INTO public.reusable_question_counters (owner_id, next_number)
SELECT owner_id, max(number) + 1 FROM public.reusable_questions GROUP BY owner_id;

UPDATE public.reusable_questions SET archived_at = updated_at WHERE NOT is_active;

ALTER TABLE public.reusable_questions ALTER COLUMN number SET NOT NULL;
CREATE UNIQUE INDEX reusable_questions_owner_number_key ON public.reusable_questions (owner_id, number);

-- Keys are assigned inside the insert. Every insert already holds the owner advisory lock
-- (LockOwnerBank), so numbers are gap-free per owner without another lock.
CREATE FUNCTION public.reusable_questions_assign_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE assigned bigint;
BEGIN
    INSERT INTO public.reusable_question_counters AS c (owner_id, next_number)
    VALUES (NEW.owner_id, 2)
    ON CONFLICT (owner_id) DO UPDATE SET next_number = c.next_number + 1
    RETURNING c.next_number - 1 INTO assigned;
    NEW.number := assigned;
    IF NOT NEW.is_active AND NEW.archived_at IS NULL THEN NEW.archived_at := now(); END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER reusable_questions_assign_number
    BEFORE INSERT ON public.reusable_questions
    FOR EACH ROW EXECUTE FUNCTION public.reusable_questions_assign_number();

-- Archive bookkeeping stays correct for every writer, including the legacy PATCH.
CREATE FUNCTION public.reusable_questions_archive_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.is_active AND NOT NEW.is_active THEN
        NEW.archived_at := now();
    ELSIF NOT OLD.is_active AND NEW.is_active THEN
        NEW.archived_at := NULL; NEW.archived_by := NULL; NEW.archive_reason := NULL; NEW.archive_note := NULL;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER reusable_questions_archive_state
    BEFORE UPDATE OF is_active ON public.reusable_questions
    FOR EACH ROW EXECUTE FUNCTION public.reusable_questions_archive_state();
