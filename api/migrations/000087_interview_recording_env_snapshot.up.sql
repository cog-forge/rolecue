-- Snapshot recording_started_at (exact 0ms reference for Video Question-Timeline Overlay)
-- and environment (immutable room snapshot for 3D vs 2D stability analysis) on public.interviews.

ALTER TABLE public.interviews
    ADD COLUMN IF NOT EXISTS recording_started_at timestamptz NULL,
    ADD COLUMN IF NOT EXISTS environment text NULL;
