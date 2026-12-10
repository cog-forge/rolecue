-- Allow Administrators to leave per-question review comments that Recruiters see on the Questions tab.
ALTER TABLE public.core_questions
    ADD COLUMN IF NOT EXISTS admin_comment text NULL,
    ADD COLUMN IF NOT EXISTS admin_commented_at timestamptz NULL;
