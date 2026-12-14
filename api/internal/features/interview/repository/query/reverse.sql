-- Reverse questions at the end of a session (KAN-416). Never graded: nothing here touches conversation_turns.

-- name: GetReverseInvite :one
SELECT reverse_invited_at FROM public.interviews WHERE id = $1;

-- name: ListReverseExchanges :many
SELECT seq, question, reply, reply_source, fixed_reason, citations
FROM public.interview_reverse_exchanges
WHERE interview_id = $1
ORDER BY seq;

-- name: InviteReverse :one
UPDATE public.interviews
SET reverse_invited_at = COALESCE(reverse_invited_at, statement_timestamp())
WHERE id = $1
RETURNING reverse_invited_at;

-- name: InsertReverseQuestion :execrows
INSERT INTO public.interview_reverse_exchanges (interview_id, seq, question)
VALUES (@interview_id, @seq, @question)
ON CONFLICT DO NOTHING;

-- name: SetReverseReply :execrows
UPDATE public.interview_reverse_exchanges
SET reply = @reply, reply_source = @reply_source, fixed_reason = sqlc.narg('fixed_reason'), citations = @citations,
    replied_at = statement_timestamp()
WHERE interview_id = @interview_id AND seq = @seq AND reply IS NULL;

-- name: GetReverseContext :one
SELECT a.job_posting_id, COALESCE(jp.title, rp.title, '')::text AS role_title
FROM public.interviews i
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
LEFT JOIN public.applications a ON a.id = i.application_id
LEFT JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE i.id = $1;
