ALTER TABLE public.core_questions
    DROP COLUMN IF EXISTS admin_commented_at,
    DROP COLUMN IF EXISTS admin_comment;
