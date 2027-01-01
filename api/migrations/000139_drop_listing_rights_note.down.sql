-- The declarations themselves cannot be brought back, so every listing gets the same placeholder.
ALTER TABLE public.avatar_listings
    ADD COLUMN rights_note text NOT NULL DEFAULT 'Not recorded';
ALTER TABLE public.avatar_listings
    ALTER COLUMN rights_note DROP DEFAULT,
    ADD CONSTRAINT avatar_listings_rights_note_chk
        CHECK (btrim(rights_note) <> '' AND char_length(rights_note) <= 2000);
