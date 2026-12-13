-- The vector extension stays: other database objects may use it, and dropping it needs elevated rights on RDS.
DROP TABLE IF EXISTS public.interview_reverse_exchanges;
ALTER TABLE public.interviews DROP COLUMN IF EXISTS reverse_invited_at;
DROP TABLE IF EXISTS public.job_posting_documents;
DROP TABLE IF EXISTS public.recruiter_document_passages;
DROP TABLE IF EXISTS public.recruiter_documents;
