BEGIN;

ALTER TABLE public.avatar_listings
    DROP CONSTRAINT avatar_listings_image_sharing_consent_chk,
    DROP COLUMN image_sharing_consent_version,
    DROP COLUMN image_sharing_consent_at;

COMMIT;
