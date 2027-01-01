-- The texts themselves cannot be brought back, so every avatar gets the same placeholder.
ALTER TABLE public.avatars
    ADD COLUMN personality text NOT NULL DEFAULT 'Not recorded';
ALTER TABLE public.avatars
    ALTER COLUMN personality DROP DEFAULT;
