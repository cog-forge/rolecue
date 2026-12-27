ALTER TABLE public.conversation_turns
    DROP CONSTRAINT conversation_turns_heard_chk,
    DROP COLUMN heard;
ALTER TABLE public.answer_drafts DROP COLUMN heard;
