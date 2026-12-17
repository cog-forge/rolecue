-- The colours a Recruiter gives to grade ranges when reading results: an ordered list of bands, each ending at
-- up_to percent. No row means the built-in bands.
CREATE TABLE public.recruiter_grade_bands (
    user_id    uuid        PRIMARY KEY REFERENCES public.users (id) ON DELETE CASCADE,
    bands      jsonb       NOT NULL CONSTRAINT recruiter_grade_bands_array_chk CHECK (jsonb_typeof(bands) = 'array'),
    updated_at timestamptz NOT NULL DEFAULT now()
);
