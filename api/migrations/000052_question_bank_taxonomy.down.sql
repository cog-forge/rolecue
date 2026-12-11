BEGIN;

ALTER TABLE public.reusable_questions
    DROP COLUMN IF EXISTS topic_id;

DROP TABLE IF EXISTS public.question_topics;

COMMIT;
