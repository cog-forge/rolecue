-- A Candidate can withdraw an application before it is decided. It is not live any more, so the posting can
-- close and refund as after a rejection, but it is not the Recruiter's verdict.
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'withdrawn';
