-- KAN-394 (spec/SPEC-KAN-394-adaptive-questions.md): adaptive core questions. interview_questions.core_question_id
-- is the question asked at a position; planned_core_question_id is what the sampler planned.

-- The state of every position of a session, in question order: what is assigned, what was planned, what the
-- last decision stored and the steering signal of the question. A row whose planned id is NULL was never
-- swapped, so its planned question is the assigned one. asked_difficulty is the difficulty of the assigned
-- question.
-- name: ListChoiceState :many
SELECT iq.position,
       iq.core_question_id,
       COALESCE(iq.planned_core_question_id, iq.core_question_id)::uuid AS planned_core_question_id,
       iq.difficulty_step,
       iq.choice_reason,
       iq.signal,
       (iq.asked_at IS NOT NULL)::boolean AS asked,
       cq.difficulty AS asked_difficulty
FROM public.interview_questions iq
JOIN public.core_questions cq ON cq.id = iq.core_question_id
WHERE iq.interview_id = @interview_id
ORDER BY iq.position;

-- Every core question of the Job Description a session was started from (the role profile's for practice, the
-- posting's for recruitment): the pool a variant is found in, with its difficulty, the distinct metrics its rubric
-- has criteria for and its Roadmap item. The rubric is joined as it is, like the sampler's bank.
-- name: ListVariantBank :many
SELECT cq.id,
       cq.difficulty,
       COALESCE(array_agg(DISTINCT rc.metric_id) FILTER (WHERE rc.metric_id IS NOT NULL), '{}')::uuid[] AS metric_ids,
       cq.roadmap_item_id
FROM public.interviews i
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
LEFT JOIN public.applications a ON a.id = i.application_id
LEFT JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.core_questions cq ON cq.jd_id = COALESCE(rp.jd_id, jp.jd_id)
LEFT JOIN public.rubric_criteria rc ON rc.rubric_id = cq.rubric_id
WHERE i.id = @interview_id
GROUP BY cq.id
ORDER BY cq.id;

-- Stores the decision for a position: the question asked there, the step now in force and why. It writes only a
-- position that was neither decided nor delivered, so a repeat, a retry or a reconnect changes nothing; the
-- affected row count says whether this call decided it.
-- name: SetQuestionChoice :execrows
UPDATE public.interview_questions
SET core_question_id = @core_question_id,
    difficulty_step = @difficulty_step::text,
    choice_reason = @choice_reason::text
WHERE interview_id = @interview_id AND position = @position
  AND choice_reason IS NULL AND asked_at IS NULL;
