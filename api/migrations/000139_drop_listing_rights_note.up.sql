-- A listing no longer carries a rights declaration. The Terms say whose image an avatar may use, and a seller
-- agrees to share that image with every submit (image_sharing_consent_at).
ALTER TABLE public.avatar_listings
    DROP CONSTRAINT IF EXISTS avatar_listings_rights_note_chk,
    DROP COLUMN IF EXISTS rights_note;
