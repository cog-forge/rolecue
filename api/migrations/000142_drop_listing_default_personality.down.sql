-- The texts themselves cannot be brought back, so every listing gets the same placeholder.
ALTER TABLE public.avatar_listings
    ADD COLUMN default_personality text NOT NULL DEFAULT 'Not recorded';
ALTER TABLE public.avatar_listings
    ALTER COLUMN default_personality DROP DEFAULT,
    ADD CONSTRAINT avatar_listings_personality_chk
        CHECK (btrim(default_personality) <> '' AND char_length(default_personality) <= 2000);
