-- KAN-414 (spec/SPEC-KAN-414-clarify-question.md): the Candidate can ask the interviewer to explain a question,
-- separate from Repeat.

-- The explanation a recruiter approved for a question, edited in the question bank, and its snapshot on the
-- posting's question: the text belongs to the exact question wording the recruiter approved.
ALTER TABLE public.reusable_questions
    ADD COLUMN clarification text,
    ADD CONSTRAINT reusable_questions_clarification_chk
        CHECK (clarification IS NULL OR char_length(clarification) BETWEEN 1 AND 600);
ALTER TABLE public.core_questions
    ADD COLUMN clarification text,
    ADD CONSTRAINT core_questions_clarification_chk
        CHECK (clarification IS NULL OR char_length(clarification) BETWEEN 1 AND 600);

-- The model rephrasings of one open question (practice only), oldest first. cardinality(texts) is the count the
-- Admin caps are checked against; the texts let the next rephrasing differ and let a capped request replay the
-- last one. Positions are conversation positions, so a follow-up has its own row.
CREATE TABLE public.interview_clarifications (
    interview_id uuid NOT NULL REFERENCES public.interviews(id) ON DELETE CASCADE,
    position     integer NOT NULL,
    texts        text[] NOT NULL,
    updated_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (interview_id, position),
    CONSTRAINT interview_clarifications_texts_chk CHECK (cardinality(texts) >= 1)
);

-- The Admin caps on those rephrasings. Settings rows are append-only versions; older rows read as the defaults.
ALTER TABLE public.business_settings
    ADD COLUMN clarifications_per_question integer NOT NULL DEFAULT 2
        CONSTRAINT business_settings_clarifications_per_question_chk CHECK (clarifications_per_question BETWEEN 0 AND 5),
    ADD COLUMN clarifications_per_session integer NOT NULL DEFAULT 8
        CONSTRAINT business_settings_clarifications_per_session_chk CHECK (clarifications_per_session BETWEEN 0 AND 50);

-- The bank's activity log records the field like the others. A separate small trigger keeps the long history
-- function of migration 069/074 untouched.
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
