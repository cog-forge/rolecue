-- Recruiters build their own hierarchy under any topic (for example Backend -> Go -> Arrays): up to 8 levels.
ALTER TABLE public.question_topics DROP CONSTRAINT IF EXISTS question_topics_depth_check;
ALTER TABLE public.question_topics ADD CONSTRAINT question_topics_depth_check CHECK (depth BETWEEN 1 AND 8);
