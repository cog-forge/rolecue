-- One upload flow for every presigned upload (refactor/unify-uploads). Additive: widens the purposes
-- and marks the rows that point at a temporary staging object, which the sweeper always deletes once
-- the upload window has passed. Rows that are not staged point at a kept document and are swept only
-- while unused.
BEGIN;

ALTER TABLE public.upload_grants DROP CONSTRAINT upload_grants_purpose_check;
ALTER TABLE public.upload_grants ADD CONSTRAINT upload_grants_purpose_check
    CHECK (purpose IN ('role_profile_pdf', 'job_posting_pdf', 'profile_photo',
        'application_cv', 'knowledge_document', 'avatar_vrm'));

ALTER TABLE public.upload_grants ADD COLUMN staged boolean NOT NULL DEFAULT false;
-- Profile photo grants always named a staging object: the verified photo is stored under a new key.
UPDATE public.upload_grants SET staged = true WHERE purpose = 'profile_photo';

DROP INDEX public.upload_grants_profile_photo_created_at_idx;
CREATE INDEX upload_grants_sweep_idx ON public.upload_grants (created_at)
    WHERE staged OR consumed_at IS NULL;

COMMIT;
