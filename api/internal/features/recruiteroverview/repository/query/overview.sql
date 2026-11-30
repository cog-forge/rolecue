-- Recruiter overview aggregates. Every query is read-only and scoped to the Job Postings the caller owns.
-- The window is [from, to): from is inclusive, to exclusive. Each query returns rows of counts, so a status
-- that has no rows still comes back as 0.

-- name: CountRecruiterOverviewApplications :one
-- Status counts are all-time; received_* count applications created inside each window.
SELECT
    count(*) FILTER (WHERE a.status = 'pending') AS pending,
    count(*) FILTER (WHERE a.status = 'interview_eligible') AS interview_eligible,
    count(*) FILTER (WHERE a.status = 'interviewed') AS interviewed,
    count(*) FILTER (WHERE a.status = 'approved') AS approved,
    count(*) FILTER (WHERE a.status = 'rejected') AS rejected,
    count(*) FILTER (WHERE a.created_at >= @window_from::timestamptz AND a.created_at < @window_to::timestamptz) AS received_in_window,
    count(*) FILTER (WHERE a.created_at >= @previous_from::timestamptz AND a.created_at < @window_from::timestamptz) AS received_in_previous_window
FROM public.applications a
JOIN public.job_postings p ON p.id = a.job_posting_id
WHERE p.recruiter_id = @recruiter_id;

-- name: CountRecruiterOverviewInterviews :one
-- Recruitment interviews of the caller's postings, completed in each window. The averages ignore
-- interviews without a score; scored_* says how many had one, so 0 means "no average" rather than a score of 0.
SELECT
    count(*) FILTER (WHERE i.completed_at >= @window_from::timestamptz AND i.completed_at < @window_to::timestamptz) AS completed_in_window,
    count(*) FILTER (WHERE i.completed_at >= @previous_from::timestamptz AND i.completed_at < @window_from::timestamptz) AS completed_in_previous_window,
    count(*) FILTER (WHERE i.score IS NOT NULL AND i.completed_at >= @window_from::timestamptz AND i.completed_at < @window_to::timestamptz) AS scored_in_window,
    count(*) FILTER (WHERE i.score IS NOT NULL AND i.completed_at >= @previous_from::timestamptz AND i.completed_at < @window_from::timestamptz) AS scored_in_previous_window,
    coalesce(avg(i.score) FILTER (WHERE i.score IS NOT NULL AND i.completed_at >= @window_from::timestamptz AND i.completed_at < @window_to::timestamptz), 0)::float8 AS average_score,
    coalesce(avg(i.score) FILTER (WHERE i.score IS NOT NULL AND i.completed_at >= @previous_from::timestamptz AND i.completed_at < @window_from::timestamptz), 0)::float8 AS previous_average_score
FROM public.interviews i
JOIN public.applications a ON a.id = i.application_id
JOIN public.job_postings p ON p.id = a.job_posting_id
WHERE p.recruiter_id = @recruiter_id AND i.type = 'recruitment';

-- name: CountRecruiterOverviewPostings :one
SELECT
    count(*) AS total,
    count(*) FILTER (WHERE status = 'open') AS open,
    count(*) FILTER (WHERE status = 'intake_closed') AS intake_closed
FROM public.job_postings
WHERE recruiter_id = @recruiter_id;

-- name: CountRecruiterOverviewActivity :many
-- Each reporting window has its own origin, so a bucket pairs the same elapsed offset in both windows.
WITH events AS (
    SELECT 'application'::text AS kind, a.created_at AS at
    FROM public.applications a
    JOIN public.job_postings p ON p.id = a.job_posting_id
    WHERE p.recruiter_id = @recruiter_id
      AND a.created_at >= @previous_from::timestamptz AND a.created_at < @window_to::timestamptz
    UNION ALL
    SELECT 'interview'::text, i.completed_at
    FROM public.interviews i
    JOIN public.applications a ON a.id = i.application_id
    JOIN public.job_postings p ON p.id = a.job_posting_id
    WHERE p.recruiter_id = @recruiter_id AND i.type = 'recruitment'
      AND i.completed_at >= @previous_from::timestamptz AND i.completed_at < @window_to::timestamptz
), placed AS (
    SELECT kind, at >= @window_from::timestamptz AS is_current,
           CASE WHEN at >= @window_from::timestamptz
             THEN at - @window_from::timestamptz
             ELSE at - @previous_from::timestamptz
           END AS elapsed
    FROM events
)
SELECT
    floor(extract(epoch FROM elapsed) / @bucket_seconds::int)::int AS bucket_index,
    count(*) FILTER (WHERE is_current AND kind = 'application') AS applications,
    count(*) FILTER (WHERE is_current AND kind = 'interview') AS interviews,
    count(*) FILTER (WHERE NOT is_current AND kind = 'application') AS previous_applications,
    count(*) FILTER (WHERE NOT is_current AND kind = 'interview') AS previous_interviews
FROM placed
GROUP BY bucket_index
ORDER BY bucket_index;

-- name: ListRecruiterTopPostings :many
-- The caller's postings ranked by applications received in the window; postings with none are left out.
SELECT p.id, p.title,
       count(*) FILTER (WHERE a.created_at >= @window_from::timestamptz AND a.created_at < @window_to::timestamptz) AS applications,
       count(*) FILTER (WHERE a.created_at >= @previous_from::timestamptz AND a.created_at < @window_from::timestamptz) AS previous_applications
FROM public.job_postings p
JOIN public.applications a ON a.job_posting_id = p.id
WHERE p.recruiter_id = @recruiter_id
  AND a.created_at >= @previous_from::timestamptz AND a.created_at < @window_to::timestamptz
GROUP BY p.id, p.title
HAVING count(*) FILTER (WHERE a.created_at >= @window_from::timestamptz AND a.created_at < @window_to::timestamptz) > 0
ORDER BY applications DESC, p.title, p.id
LIMIT @row_limit;
