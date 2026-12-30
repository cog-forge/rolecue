-- Grading reads probes and red flags from the posting's own copy, like the expected answer, so an edit in the
-- Question Bank no longer changes an approved posting.
ALTER TABLE public.core_questions
    ADD COLUMN follow_up_probes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(follow_up_probes) <= 5),
    ADD COLUMN red_flags        text[] NOT NULL DEFAULT '{}' CHECK (cardinality(red_flags) <= 5);

UPDATE public.core_questions cq
SET follow_up_probes = rq.follow_up_probes, red_flags = rq.red_flags
FROM public.reusable_questions rq
WHERE rq.id = cq.source_bank_question_id;
