-- A spoken answer is first a draft the Candidate confirms, records again or adds to (KAN-389). One row per
-- interview, for the open question only; it is not an answer and nothing scores it. Storing the answer or
-- ending the session removes it.
BEGIN;

CREATE TABLE public.answer_drafts (
    interview_id uuid PRIMARY KEY REFERENCES public.interviews (id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position >= 1),
    kind text NOT NULL CHECK (kind IN ('core', 'follow_up')),
    question text NOT NULL,
    asked_at timestamptz NOT NULL,
    transcript text NOT NULL,
    audio_ms bigint NOT NULL DEFAULT 0 CHECK (audio_ms >= 0),
    take integer NOT NULL CHECK (take >= 1),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

COMMIT;
