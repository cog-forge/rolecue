-- A Candidate can correct the transcript of a spoken answer before it is stored. What speech-to-text heard is
-- kept next to the text they sent, so the Recruiter can see that an answer was edited and what was said. NULL
-- means that nothing was changed, or that the answer was typed.
ALTER TABLE public.answer_drafts ADD COLUMN heard text;
ALTER TABLE public.conversation_turns
    ADD COLUMN heard text,
    ADD CONSTRAINT conversation_turns_heard_chk CHECK (heard IS NULL OR NOT skipped);
