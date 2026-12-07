-- AI analysis of a recruitment recording, asked for by the owning Recruiter. The Recruiter reaches an
-- Application only through a Job Posting they own; someone else's posting, or an Application that is not on
-- it, is not found.

-- The Application, its interview and the state of the recording, through the Recruiter's own posting.
-- name: GetAnalysisTarget :one
SELECT i.id AS interview_id, COALESCE(i.record_status, 'none')::text AS record_status,
       COALESCE(i.completed_at IS NOT NULL, false)::boolean AS completed
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
LEFT JOIN public.interviews i ON i.application_id = a.id
WHERE a.id = @application_id AND a.job_posting_id = @job_posting_id AND jp.recruiter_id = @recruiter_id;

-- name: GetVideoAnalysis :one
SELECT application_id, interview_id, status, requested_by, attempts, COALESCE(operation_url, '')::text AS operation_url,
       summary, events, usage, failure_reason, requested_at, started_at, finished_at
FROM public.application_video_analyses
WHERE application_id = @application_id;

-- A request starts an analysis, or starts it again after a failure while attempts remain. A queued, running or
-- succeeded row is left alone, so two requests that raced both read the same row. A row that failed with the
-- attempts used up is left alone too; the caller reads it back and refuses.
-- name: QueueVideoAnalysis :exec
INSERT INTO public.application_video_analyses AS a (application_id, interview_id, status, requested_by, attempts)
VALUES (@application_id, @interview_id, 'queued', @requested_by, 1)
ON CONFLICT (application_id) DO UPDATE
    SET status = 'queued', requested_by = EXCLUDED.requested_by, attempts = a.attempts + 1,
        operation_url = NULL, summary = NULL, events = '[]'::jsonb, usage = NULL, failure_reason = NULL,
        requested_at = CURRENT_TIMESTAMP, started_at = NULL, finished_at = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE a.status = 'failed' AND a.attempts < @max_attempts::int;

-- The rows the System Handler still has work on, oldest first.
-- name: ListOpenVideoAnalyses :many
SELECT application_id, interview_id, status, requested_by, attempts, COALESCE(operation_url, '')::text AS operation_url,
       summary, events, usage, failure_reason, requested_at, started_at, finished_at
FROM public.application_video_analyses
WHERE status IN ('queued', 'running')
ORDER BY requested_at, application_id
LIMIT @batch_size::int;

-- The provider accepted the recording. Only a queued row can start.
-- name: MarkVideoAnalysisRunning :execrows
UPDATE public.application_video_analyses
SET status = 'running', operation_url = @operation_url, started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE application_id = @application_id AND status = 'queued';

-- name: MarkVideoAnalysisSucceeded :execrows
UPDATE public.application_video_analyses
SET status = 'succeeded', summary = @summary, events = @events, usage = @usage, operation_url = NULL,
    failure_reason = NULL, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE application_id = @application_id AND status = 'running';

-- name: MarkVideoAnalysisFailed :execrows
UPDATE public.application_video_analyses
SET status = 'failed', failure_reason = @failure_reason, operation_url = NULL,
    finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE application_id = @application_id AND status IN ('queued', 'running');

-- A Recruiter read of a finished analysis is audited like a recording or transcript read.
-- name: InsertVideoAnalysisAccess :exec
INSERT INTO public.recruiter_access_audit (recruiter_id, application_id, interview_id, action)
VALUES (@recruiter_id, @application_id, @interview_id, 'video_analysis_view');
