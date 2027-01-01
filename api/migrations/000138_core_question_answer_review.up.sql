-- The question was reworded while its reference answer stayed: grading is not configured again until the
-- Recruiter confirms or rewrites the answer.
ALTER TABLE public.core_questions ADD COLUMN answer_review_needed boolean NOT NULL DEFAULT false;
