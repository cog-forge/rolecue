-- KAN-410: a Candidate can skip the open question on purpose. A skip stores a turn like any answer, so the
-- question order and reconnect are unchanged, and the flag keeps it apart from an answer whose text
-- transcript retention cleared (both have a NULL answer).
ALTER TABLE public.conversation_turns
    ADD COLUMN skipped boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT conversation_turns_skipped_chk CHECK (NOT skipped OR answer IS NULL);

-- When a recording of this core question could not be turned into text. It matters only when the question
-- ends without an answer: such a question is not the Candidate's doing.
ALTER TABLE public.interview_questions ADD COLUMN stt_failed_at timestamptz;
