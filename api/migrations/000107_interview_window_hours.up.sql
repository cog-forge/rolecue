-- How long a CV-approved Candidate has to complete the recruitment interview, chosen per posting.
ALTER TABLE public.job_postings
    ADD COLUMN interview_window_hours integer NOT NULL DEFAULT 24
    CONSTRAINT job_postings_interview_window_hours_check CHECK (interview_window_hours BETWEEN 1 AND 336);
