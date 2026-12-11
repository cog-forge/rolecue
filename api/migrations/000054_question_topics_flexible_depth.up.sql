BEGIN;

-- Allow flexible recursive nesting: Topic -> Subtopic -> Subtopic -> ... (up to depth 6).
ALTER TABLE public.question_topics
    DROP CONSTRAINT IF EXISTS question_topics_depth_check;

ALTER TABLE public.question_topics
    ADD CONSTRAINT question_topics_depth_check CHECK (depth BETWEEN 1 AND 6);

COMMIT;
