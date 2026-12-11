ALTER TABLE public.answer_drafts
    ADD COLUMN low_confidence boolean NOT NULL DEFAULT false;
