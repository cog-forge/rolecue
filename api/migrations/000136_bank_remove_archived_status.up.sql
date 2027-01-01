-- The Question Bank no longer has an archived state: a question is kept or deleted. Rows that were archived are
-- deleted for good (owner decision, 2027-01-01). The is_active column and the archive columns stay, unused, and
-- the constraint keeps the state from coming back.
DELETE FROM public.reusable_questions WHERE NOT is_active;

ALTER TABLE public.reusable_questions
    ADD CONSTRAINT reusable_questions_never_archived CHECK (is_active);

DELETE FROM public.bank_options WHERE kind = 'archive_reason';
-- Plan values and account overrides of the key go with it (ON DELETE CASCADE).
DELETE FROM public.entitlement_definitions WHERE key = 'qbank.archive_retention_days';
