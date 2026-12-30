-- The texts themselves cannot be brought back.
ALTER TABLE public.reusable_questions
    ADD COLUMN clarification text,
    ADD CONSTRAINT reusable_questions_clarification_chk
        CHECK (clarification IS NULL OR char_length(clarification) BETWEEN 1 AND 600);
ALTER TABLE public.core_questions
    ADD COLUMN clarification text,
    ADD CONSTRAINT core_questions_clarification_chk
        CHECK (clarification IS NULL OR char_length(clarification) BETWEEN 1 AND 600);
CREATE FUNCTION public.reusable_questions_clarification_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO public.reusable_question_events (question_id, owner_id, actor_id, type, field, old_value, new_value)
    VALUES (NEW.id, NEW.owner_id, NEW.owner_id, 'field_changed', 'clarification', to_jsonb(OLD.clarification), to_jsonb(NEW.clarification));
    RETURN NULL;
END $$;

CREATE TRIGGER reusable_questions_clarification_history
    AFTER UPDATE OF clarification ON public.reusable_questions
    FOR EACH ROW WHEN (OLD.clarification IS DISTINCT FROM NEW.clarification)
    EXECUTE FUNCTION public.reusable_questions_clarification_history();
