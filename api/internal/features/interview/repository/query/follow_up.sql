-- name: GetOpenFollowUp :one
SELECT follow_up_text, follow_up_asked_at, follow_up_cues
FROM public.interview_questions
WHERE interview_id = @interview_id AND position = @position AND follow_up_text IS NOT NULL;

-- name: SetOpenFollowUp :one
UPDATE public.interview_questions
SET follow_up_text = @follow_up_text,
    follow_up_asked_at = statement_timestamp(),
    follow_up_cues = @follow_up_cues
WHERE interview_id = @interview_id AND position = @position
RETURNING follow_up_asked_at;

-- name: ClearOpenFollowUp :exec
UPDATE public.interview_questions
SET follow_up_text = NULL, follow_up_asked_at = NULL, follow_up_cues = NULL
WHERE interview_id = @interview_id AND follow_up_text IS NOT NULL;
