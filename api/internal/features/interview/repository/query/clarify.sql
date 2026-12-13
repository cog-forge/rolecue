-- Clarifying a question (KAN-414, spec/SPEC-KAN-414-clarify-question.md).

-- What the open question needs: the session type and the role title; for the core question the position belongs
-- to, the approved explanation snapshot and the material the leak guard compares a rephrasing with (the
-- reference answer, and the Question Bank probes and red flags). A question that did not come from the bank has
-- no probes or red flags. Nothing here is ever sent to the model.
-- name: GetClarifyBase :one
SELECT i.type::text AS type, COALESCE(rp.title, '')::text AS role_title,
       COALESCE(cq.clarification, '')::text AS approved,
       COALESCE(cq.expected_answer, '')::text AS expected_answer,
       COALESCE(rq.follow_up_probes, '{}')::text[] AS probes,
       COALESCE(rq.red_flags, '{}')::text[] AS red_flags
FROM public.interviews i
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
LEFT JOIN public.applications a ON a.id = i.application_id
LEFT JOIN public.interview_questions iq ON iq.interview_id = i.id AND iq.position = @question_number
LEFT JOIN public.core_questions cq ON cq.id = iq.core_question_id
LEFT JOIN public.reusable_questions rq ON rq.id = cq.source_bank_question_id
WHERE i.id = @id AND COALESCE(rp.candidate_id, a.candidate_id) = @candidate_id;

-- name: ListInterviewClarifications :many
SELECT position, texts FROM public.interview_clarifications
WHERE interview_id = @interview_id
ORDER BY position;

-- name: AppendInterviewClarification :one
INSERT INTO public.interview_clarifications (interview_id, position, texts)
VALUES (@interview_id, @position, ARRAY[@text::text])
ON CONFLICT (interview_id, position) DO UPDATE
SET texts = array_append(public.interview_clarifications.texts, @text::text), updated_at = now()
RETURNING texts;
