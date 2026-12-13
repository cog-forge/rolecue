-- Configurable Question Bank vocabularies (status, difficulty, question type, seniority, archive reason).
-- System values keep their stable keys; an account can rename, recolour, reorder and hide them, and add its own.
-- Questions keep storing the key, so renaming never rewrites question rows.

CREATE TABLE public.bank_options (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('status', 'difficulty', 'question_type', 'seniority', 'archive_reason')),
    key         text NOT NULL CHECK (char_length(key) BETWEEN 1 AND 64),
    is_custom   boolean NOT NULL DEFAULT false,
    name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    color       text NOT NULL DEFAULT '' CHECK (color ~ '^(|#[0-9a-f]{6})$'),
    description text CHECK (description IS NULL OR char_length(description) <= 200),
    position    integer NOT NULL DEFAULT 0,
    hidden      boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_id, kind, key)
);
CREATE INDEX bank_options_owner_kind_idx ON public.bank_options (owner_id, kind);

-- Seniority: an account can add levels of its own. NULL owner = the shared system level (job postings use these).
ALTER TABLE public.levels
    ADD COLUMN owner_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX levels_owner_name_key ON public.levels (owner_id, lower(name)) WHERE owner_id IS NOT NULL;

-- A custom level must never shadow a system level: job description extraction resolves levels by name.
CREATE FUNCTION public.levels_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.owner_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.levels l WHERE l.owner_id IS NULL AND lower(l.name) = lower(NEW.name)) THEN
        RAISE EXCEPTION 'level name % is reserved by a system level', NEW.name USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER levels_guard BEFORE INSERT OR UPDATE OF name, owner_id ON public.levels
    FOR EACH ROW EXECUTE FUNCTION public.levels_guard();

-- Difficulty, question type and archive reason become open vocabularies: any key an account defined.
DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT c.conname FROM pg_constraint c
        WHERE c.conrelid = 'public.reusable_questions'::regclass AND c.contype = 'c'
          AND (pg_get_constraintdef(c.oid) ILIKE '%difficulty%'
            OR pg_get_constraintdef(c.oid) ILIKE '%question_type%'
            OR pg_get_constraintdef(c.oid) ILIKE '%archive_reason%')
    LOOP
        EXECUTE format('ALTER TABLE public.reusable_questions DROP CONSTRAINT %I', r.conname);
    END LOOP;
END $$;

ALTER TABLE public.reusable_questions
    ADD CONSTRAINT reusable_questions_difficulty_key_check CHECK (difficulty IS NULL OR difficulty ~ '^[a-z0-9_]{1,40}$'),
    ADD CONSTRAINT reusable_questions_question_type_key_check CHECK (question_type IS NULL OR question_type ~ '^[a-z0-9_]{1,40}$'),
    ADD CONSTRAINT reusable_questions_archive_reason_key_check CHECK (archive_reason IS NULL OR archive_reason ~ '^[a-z0-9_]{1,40}$'),
    ADD COLUMN status_key text CHECK (status_key IS NULL OR status_key ~ '^[a-z0-9_]{1,40}$');
CREATE INDEX reusable_questions_status_key_idx ON public.reusable_questions (owner_id, status_key) WHERE status_key IS NOT NULL;

INSERT INTO public.entitlement_definitions (key, value_type, min_value, max_value, system_default, description) VALUES
 ('qbank.max_custom_options', 'int', 0, 200, '10', 'Custom statuses, difficulties, question types, seniority levels and archive reasons a recruiter can add (per list)');
INSERT INTO public.plan_entitlements (plan_tier, key, value) VALUES
 ('starter', 'qbank.max_custom_options', '10'), ('growth', 'qbank.max_custom_options', '30'), ('enterprise', 'qbank.max_custom_options', '100');

-- Activity log: the custom status is part of the history, like the other fields.
CREATE OR REPLACE FUNCTION public.reusable_questions_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v integer;
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'created');
        INSERT INTO public.reusable_question_versions (question_id, version, content, expected_answer, rubric_id, created_by)
        VALUES (NEW.id, 1, NEW.content, NEW.expected_answer, NEW.rubric_id, NEW.owner_id);
        RETURN NULL;
    END IF;

    IF NEW.content IS DISTINCT FROM OLD.content THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'content', to_jsonb(OLD.content), to_jsonb(NEW.content));
    END IF;
    IF NEW.expected_answer IS DISTINCT FROM OLD.expected_answer THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'expected_answer', to_jsonb(OLD.expected_answer), to_jsonb(NEW.expected_answer));
    END IF;
    IF NEW.rubric_id IS DISTINCT FROM OLD.rubric_id THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'rubric_id', to_jsonb(OLD.rubric_id), to_jsonb(NEW.rubric_id));
    END IF;
    IF NEW.difficulty IS DISTINCT FROM OLD.difficulty THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'difficulty', to_jsonb(OLD.difficulty), to_jsonb(NEW.difficulty));
    END IF;
    IF NEW.question_type IS DISTINCT FROM OLD.question_type THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'question_type', to_jsonb(OLD.question_type), to_jsonb(NEW.question_type));
    END IF;
    IF NEW.level_id IS DISTINCT FROM OLD.level_id THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'level_id', to_jsonb(OLD.level_id), to_jsonb(NEW.level_id));
    END IF;
    IF NEW.status_key IS DISTINCT FROM OLD.status_key THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'status_key', to_jsonb(OLD.status_key), to_jsonb(NEW.status_key));
    END IF;
    IF NEW.topic_id IS DISTINCT FROM OLD.topic_id THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'topic_id', to_jsonb(OLD.topic_id), to_jsonb(NEW.topic_id));
    END IF;
    IF NEW.tags IS DISTINCT FROM OLD.tags THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'labels_changed', 'labels', to_jsonb(OLD.tags), to_jsonb(NEW.tags));
    END IF;
    IF NEW.answer_time_seconds IS DISTINCT FROM OLD.answer_time_seconds THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'answer_time_seconds', to_jsonb(OLD.answer_time_seconds), to_jsonb(NEW.answer_time_seconds));
    END IF;
    IF NEW.follow_up_probes IS DISTINCT FROM OLD.follow_up_probes THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'follow_up_probes', to_jsonb(OLD.follow_up_probes), to_jsonb(NEW.follow_up_probes));
    END IF;
    IF NEW.red_flags IS DISTINCT FROM OLD.red_flags THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'red_flags', to_jsonb(OLD.red_flags), to_jsonb(NEW.red_flags));
    END IF;
    IF NEW.private_notes IS DISTINCT FROM OLD.private_notes THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'private_notes');
    END IF;
    IF NEW.custom_fields IS DISTINCT FROM OLD.custom_fields THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'custom_fields', OLD.custom_fields, NEW.custom_fields);
    END IF;
    IF OLD.is_active AND NOT NEW.is_active THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, new_value)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'archived',
                jsonb_build_object('reason', NEW.archive_reason, 'note', NEW.archive_note));
    ELSIF NOT OLD.is_active AND NEW.is_active THEN
        INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type)
        VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'restored');
    END IF;

    IF NEW.content IS DISTINCT FROM OLD.content
       OR NEW.expected_answer IS DISTINCT FROM OLD.expected_answer
       OR NEW.rubric_id IS DISTINCT FROM OLD.rubric_id THEN
        SELECT COALESCE(max(version), 0) + 1 INTO v FROM public.reusable_question_versions WHERE question_id = NEW.id;
        INSERT INTO public.reusable_question_versions (question_id, version, content, expected_answer, rubric_id, created_by)
        VALUES (NEW.id, v, NEW.content, NEW.expected_answer, NEW.rubric_id, NEW.owner_id);
        DELETE FROM public.reusable_question_versions
        WHERE question_id = NEW.id AND version <= v - 50;
    END IF;
    RETURN NULL;
END $$;
