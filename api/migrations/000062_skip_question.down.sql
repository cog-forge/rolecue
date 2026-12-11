ALTER TABLE public.interview_questions DROP COLUMN stt_failed_at;
ALTER TABLE public.conversation_turns
    DROP CONSTRAINT conversation_turns_skipped_chk,
    DROP COLUMN skipped;
