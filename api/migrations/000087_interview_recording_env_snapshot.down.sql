ALTER TABLE public.interviews
    DROP COLUMN IF EXISTS environment,
    DROP COLUMN IF EXISTS recording_started_at;
