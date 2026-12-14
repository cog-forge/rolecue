-- The vector extension stays: other database objects may use it, and dropping it needs elevated rights on RDS.
DELETE FROM public.ai_price_rates
WHERE provider = 'azure_foundry' AND model = 'text-embedding-3-small' AND meter = 'input_tokens' AND created_by IS NULL;
DROP TABLE IF EXISTS public.interview_reverse_exchanges;
ALTER TABLE public.interviews DROP COLUMN IF EXISTS reverse_invited_at;
DROP TABLE IF EXISTS public.job_posting_documents;
DROP TABLE IF EXISTS public.recruiter_document_passages;
DROP TABLE IF EXISTS public.recruiter_documents;
