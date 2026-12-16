-- AI hiring advice of an interviewed Application. The Recruiter reaches an Application only through a Job
-- Posting they own; someone else's posting, or an Application that is not on it, is not found.

-- The Application, the posting title and the interview session, found through the Recruiter's own posting.
-- name: GetAdviceTarget :one
SELECT a.status::text AS status, jp.title, i.id AS interview_id
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
LEFT JOIN public.interviews i ON i.application_id = a.id
WHERE a.id = @application_id AND a.job_posting_id = @job_posting_id AND jp.recruiter_id = @recruiter_id;

-- name: GetApplicationAdvice :one
SELECT application_id, verdict, confidence::float8 AS confidence, summary, strengths, concerns,
       explanation_source, decision_model, created_at
FROM public.application_ai_advice
WHERE application_id = @application_id;

-- The first advice wins: a second request that raced the first leaves the stored row alone and reads it.
-- name: InsertApplicationAdvice :exec
INSERT INTO public.application_ai_advice
    (application_id, verdict, confidence, summary, strengths, concerns, explanation_source, decision_model, created_at)
VALUES (@application_id, @verdict, @confidence::float8, @summary, @strengths, @concerns, @explanation_source, @decision_model, @created_at)
ON CONFLICT (application_id) DO NOTHING;

-- A Recruiter reading the stored advice is audited like reading the transcript it summarizes (KAN-296):
-- the advice is built from the interview's answers and scores. Same table and action as the transcript read.
-- name: InsertAdviceAccess :exec
INSERT INTO public.recruiter_access_audit (recruiter_id, application_id, interview_id, action)
VALUES (@recruiter_id, @application_id, @interview_id, 'transcript_view');
