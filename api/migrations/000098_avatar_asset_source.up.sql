-- Ready-made VRM uploads (lane vrm-upload): where a model came from and what its VRM file says about itself.
--
--   source    'converted' for an Avaturn GLB run through the Blender converter (every row so far), 'uploaded' for a
--             VRM 1.0 the owner brought. An uploaded model is private practice material until a listing review.
--   vrm_meta  the sanitized VRM 1.0 meta of an uploaded model (name, authors, licence link and terms, lip-sync
--             flag, size counters); NULL for converted models. Never holds the model itself.
BEGIN;

ALTER TABLE public.avatar_assets
    ADD COLUMN source text NOT NULL DEFAULT 'converted',
    ADD COLUMN vrm_meta jsonb,
    ADD CONSTRAINT avatar_assets_source_chk CHECK (source IN ('converted', 'uploaded')),
    ADD CONSTRAINT avatar_assets_vrm_meta_chk CHECK (vrm_meta IS NULL OR jsonb_typeof(vrm_meta) = 'object');

COMMIT;
