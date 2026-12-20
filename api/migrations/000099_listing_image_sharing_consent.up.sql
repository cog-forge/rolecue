-- Consent to share the personal image of a listed avatar (an avatar made from a photo can carry the seller's face).
--
--   image_sharing_consent_at       when the seller last agreed, set by every submit or resubmit for review.
--   image_sharing_consent_version  which wording of the consent the seller agreed to (domain.ImageSharingConsentVersion).
--
-- Both NULL for listings submitted before the consent existed; both set together from then on.
BEGIN;

ALTER TABLE public.avatar_listings
    ADD COLUMN image_sharing_consent_at timestamptz,
    ADD COLUMN image_sharing_consent_version text,
    ADD CONSTRAINT avatar_listings_image_sharing_consent_chk
        CHECK ((image_sharing_consent_at IS NULL) = (image_sharing_consent_version IS NULL));

COMMIT;
