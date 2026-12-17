CREATE TABLE public.quota_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 quota_key text NOT NULL CHECK (quota_key IN ('max_active_job_postings','daily_ai_actions_limit')),
 previous integer NOT NULL CHECK (previous > 0),
 requested integer NOT NULL CHECK (requested > previous),
 reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'pending',
 approved integer,
 note text NOT NULL DEFAULT '' CHECK (length(note)<=500),
 decided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
 decided_at timestamptz,
 CHECK ((status='pending' AND decided_at IS NULL AND approved IS NULL)
 OR (status='approved' AND decided_at IS NOT NULL AND approved IS NOT NULL AND approved>0)
 OR (status='rejected' AND decided_at IS NOT NULL AND approved IS NULL AND length(trim(note))>0))
);
CREATE UNIQUE INDEX quota_one_pending ON public.quota_requests(user_id, quota_key) WHERE status='pending';
CREATE INDEX quota_history ON public.quota_requests(user_id,created_at DESC);
