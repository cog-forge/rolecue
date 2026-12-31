-- An avatar no longer has a personality. The interview never read the text: an avatar only decides how the
-- interviewer looks.
ALTER TABLE public.avatars
    DROP COLUMN IF EXISTS personality;
