-- KAN-415 (spec/SPEC-KAN-415-transition-and-closing.md): the topic keys of two core question positions, to tell
-- whether the interviewer says a transition line before the next core question. The topic of a practice
-- question is its Roadmap item; the topic of a recruitment question is the Question Bank topic it was copied
-- from. NULL means unknown (not mapped, or written for the posting). The question read is the one assigned to
-- the position, so a KAN-394 variant counts, not the planned question. Read only.
-- name: ListTopicKeys :many
SELECT iq.position,
       (i.application_id IS NULL)::boolean AS practice,
       cq.roadmap_item_id,
       rq.topic_id AS bank_topic_id
FROM public.interviews i
JOIN public.interview_questions iq ON iq.interview_id = i.id
JOIN public.core_questions cq ON cq.id = iq.core_question_id
LEFT JOIN public.reusable_questions rq ON rq.id = cq.source_bank_question_id
WHERE i.id = @interview_id AND iq.position IN (@previous_position::int, @position::int)
ORDER BY iq.position;
