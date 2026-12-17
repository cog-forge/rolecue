BEGIN;

ALTER TABLE public.avatar_assets
    DROP CONSTRAINT avatar_assets_vrm_meta_chk,
    DROP CONSTRAINT avatar_assets_source_chk,
    DROP COLUMN vrm_meta,
    DROP COLUMN source;

COMMIT;
