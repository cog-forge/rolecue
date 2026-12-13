-- Activity log, versions and links (spec §9). Written by triggers in the same transaction as the change,
-- so every writer (legacy PATCH, bulk-save confirm, the v2 API) is covered. The bank is single-owner, so the
-- actor of a database change is the owner.

CREATE TABLE public.reusable_question_events (
    id          bigserial PRIMARY KEY,
    question_id uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    owner_id    uuid NOT NULL,
    actor_id    uuid NOT NULL,
    type        text NOT NULL,
    field       text,
    old_value   jsonb,
    new_value   jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reusable_question_events_question_idx ON public.reusable_question_events (question_id, id DESC);

CREATE TABLE public.reusable_question_versions (
    question_id     uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    version         integer NOT NULL,
    content         text NOT NULL,
    expected_answer text,
    rubric_id       uuid,
    created_by      uuid NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (question_id, version)
);

CREATE TABLE public.reusable_question_links (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    from_id    uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    to_id      uuid NOT NULL REFERENCES public.reusable_questions(id) ON DELETE CASCADE,
    type       text NOT NULL CHECK (type IN ('variant_of','follow_up_of','duplicates','replaces')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (from_id <> to_id),
    UNIQUE (from_id, to_id, type)
);
CREATE INDEX reusable_question_links_to_idx ON public.reusable_question_links (to_id);

CREATE FUNCTION public.reusable_questions_history() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE TRIGGER reusable_questions_history
    AFTER INSERT OR UPDATE ON public.reusable_questions
    FOR EACH ROW EXECUTE FUNCTION public.reusable_questions_history();

-- Existing rows get a first version so revert and diff have a baseline.
INSERT INTO public.reusable_question_versions (question_id, version, content, expected_answer, rubric_id, created_by)
SELECT id, 1, content, expected_answer, rubric_id, owner_id FROM public.reusable_questions;
INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, created_at)
SELECT id, owner_id, owner_id, 'created', created_at FROM public.reusable_questions;
