-- The answer draft of an interview (KAN-389): the transcribed answer to the open question that the
-- Candidate has not confirmed yet.
-- name: GetAnswerDraft :one
SELECT position, kind, question, asked_at, transcript, heard, audio_ms, take, low_confidence,
       replace_count, append_count, client_thinking_ms, was_held
FROM public.answer_drafts
WHERE interview_id = @interview_id;

-- name: UpsertAnswerDraft :exec
INSERT INTO public.answer_drafts (
    interview_id, position, kind, question, asked_at, transcript, heard, audio_ms, take, low_confidence,
    replace_count, append_count, client_thinking_ms, was_held
)
VALUES (
    @interview_id, @position, @kind, @question, @asked_at, @transcript, @heard, @audio_ms, @take, @low_confidence,
    @replace_count, @append_count, @client_thinking_ms, @was_held
)
ON CONFLICT (interview_id) DO UPDATE
SET position = EXCLUDED.position, kind = EXCLUDED.kind, question = EXCLUDED.question, asked_at = EXCLUDED.asked_at,
    transcript = EXCLUDED.transcript, heard = EXCLUDED.heard, audio_ms = EXCLUDED.audio_ms, take = EXCLUDED.take,
    low_confidence = EXCLUDED.low_confidence,
    replace_count = EXCLUDED.replace_count, append_count = EXCLUDED.append_count,
    client_thinking_ms = EXCLUDED.client_thinking_ms, was_held = EXCLUDED.was_held,
    updated_at = statement_timestamp();

-- name: DeleteAnswerDraft :exec
DELETE FROM public.answer_drafts WHERE interview_id = @interview_id;

-- Drafts nobody will confirm any more, such as one of a session left open by a closed recruitment window.
-- name: DeleteStaleAnswerDrafts :execrows
DELETE FROM public.answer_drafts WHERE updated_at < @updated_before::timestamptz;

-- name: UpsertTurnTelemetry :exec
INSERT INTO public.turn_telemetry (
    interview_id, position, input_mode, speaking_duration_ms, client_thinking_ms,
    retake_count, replace_count, append_count, repeat_count, nudge_count,
    low_confidence, was_held, had_reconnect, word_count
)
VALUES (
    @interview_id, @position, @input_mode, @speaking_duration_ms, @client_thinking_ms,
    @retake_count, @replace_count, @append_count, @repeat_count, @nudge_count,
    @low_confidence, @was_held, @had_reconnect, @word_count
)
ON CONFLICT (interview_id, position) DO NOTHING;
