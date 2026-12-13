DELETE FROM public.question_topics WHERE depth > 4;
ALTER TABLE public.question_topics DROP CONSTRAINT IF EXISTS question_topics_depth_check;
ALTER TABLE public.question_topics ADD CONSTRAINT question_topics_depth_check CHECK (depth BETWEEN 1 AND 4);
