-- What a posting said when it was last sent for review, so a rejected one cannot come back unchanged.
ALTER TABLE public.job_postings ADD COLUMN submitted_fingerprint text;
