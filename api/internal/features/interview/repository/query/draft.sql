-- The answer draft of an interview (KAN-389): the transcribed answer to the open question that the
-- Candidate has not confirmed yet.
-- name: GetAnswerDraft :one
SELECT position, kind, question, asked_at, transcript, audio_ms, take
FROM public.answer_drafts
WHERE interview_id = @interview_id;

-- name: UpsertAnswerDraft :exec
INSERT INTO public.answer_drafts (interview_id, position, kind, question, asked_at, transcript, audio_ms, take)
VALUES (@interview_id, @position, @kind, @question, @asked_at, @transcript, @audio_ms, @take)
ON CONFLICT (interview_id) DO UPDATE
SET position = EXCLUDED.position, kind = EXCLUDED.kind, question = EXCLUDED.question, asked_at = EXCLUDED.asked_at,
    transcript = EXCLUDED.transcript, audio_ms = EXCLUDED.audio_ms, take = EXCLUDED.take,
    updated_at = statement_timestamp();

-- name: DeleteAnswerDraft :exec
DELETE FROM public.answer_drafts WHERE interview_id = @interview_id;

-- Drafts nobody will confirm any more, such as one of a session left open by a closed recruitment window.
-- name: DeleteStaleAnswerDrafts :execrows
DELETE FROM public.answer_drafts WHERE updated_at < @updated_before::timestamptz;
