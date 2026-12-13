-- Restore the history trigger body from before status_key existed.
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

UPDATE public.reusable_questions SET difficulty = NULL WHERE difficulty IS NOT NULL AND difficulty NOT IN ('easy', 'medium', 'hard');
UPDATE public.reusable_questions SET question_type = NULL
 WHERE question_type IS NOT NULL AND question_type NOT IN ('conceptual', 'practical', 'debugging', 'problem_solving', 'system_design', 'behavioral');
UPDATE public.reusable_questions SET archive_reason = NULL
 WHERE archive_reason IS NOT NULL AND archive_reason NOT IN ('outdated', 'too_easy', 'leaked', 'duplicate', 'other');
UPDATE public.reusable_questions SET level_id = NULL WHERE level_id IN (SELECT id FROM public.levels WHERE owner_id IS NOT NULL);

ALTER TABLE public.reusable_questions
    DROP CONSTRAINT reusable_questions_difficulty_key_check,
    DROP CONSTRAINT reusable_questions_question_type_key_check,
    DROP CONSTRAINT reusable_questions_archive_reason_key_check,
    DROP COLUMN status_key;
ALTER TABLE public.reusable_questions
    ADD CONSTRAINT reusable_questions_difficulty_check CHECK (difficulty IN ('easy', 'medium', 'hard')),
    ADD CONSTRAINT reusable_questions_question_type_check CHECK (
        question_type IS NULL OR question_type IN ('conceptual', 'practical', 'debugging', 'problem_solving', 'system_design', 'behavioral')),
    ADD CONSTRAINT reusable_questions_archive_reason_check CHECK (
        archive_reason IS NULL OR archive_reason IN ('outdated', 'too_easy', 'leaked', 'duplicate', 'other'));

DELETE FROM public.plan_entitlements WHERE key = 'qbank.max_custom_options';
DELETE FROM public.entitlement_definitions WHERE key = 'qbank.max_custom_options';

DROP TRIGGER levels_guard ON public.levels;
DROP FUNCTION public.levels_guard();
DELETE FROM public.levels WHERE owner_id IS NOT NULL;
DROP INDEX public.levels_owner_name_key;
ALTER TABLE public.levels DROP COLUMN owner_id, DROP COLUMN created_at;
DROP TABLE public.bank_options;
