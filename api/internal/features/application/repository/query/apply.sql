-- Candidate side of Applications: applying to an open Job Posting and reading the Candidate's own
-- Applications. Every query filters by the Candidate, so another Candidate's Application is not found.

-- Serializes applications of one Candidate to one posting (KTD6). The key is hashed, so the lock
-- needs no migration. It is released at commit or rollback.
-- name: LockApplyKey :exec
SELECT pg_advisory_xact_lock(hashtextextended(@lock_key::text, 0));

-- FOR SHARE conflicts with the NO KEY UPDATE lock that Close Intake and screening take, so a submission
-- waits for an in-flight close and then sees intake_closed. A weaker lock would let an Application slip
-- in beside the close, survive its pending rejection, and keep the posting from ever closing. The
-- recruiter lock check mirrors the job board: a locked Recruiter's posting is hidden, not closed.
-- funded mirrors it too: an open posting without interview slots does not take Applications yet.
-- name: LockApplyPosting :one
SELECT jp.status::text AS status,
       (jp.interview_slot IS NOT NULL)::boolean AS funded,
       (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))::boolean AS recruiter_locked
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
WHERE jp.id = @id
FOR SHARE OF jp;

-- The same state without a lock, read before the CV is uploaded so an unfunded posting is refused
-- without storing anything. The insert re-checks it under the lock.
-- name: GetApplyPostingState :one
SELECT jp.status::text AS status,
       (jp.interview_slot IS NOT NULL)::boolean AS funded,
       (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))::boolean AS recruiter_locked
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
WHERE jp.id = @id;

-- name: CandidateHasApplication :one
SELECT EXISTS (
    SELECT 1 FROM public.applications
    WHERE job_posting_id = @job_posting_id AND candidate_id = @candidate_id
)::boolean AS applied;

-- New Applications start pending. cv_path is the storage key of the uploaded PDF.
-- name: InsertCandidateApplication :one
INSERT INTO public.applications (job_posting_id, candidate_id, status, cv_path)
VALUES (@job_posting_id, @candidate_id, 'pending', @cv_path)
RETURNING id, job_posting_id, status::text AS status, created_at;

-- The Candidate's own Applications, prioritizing those that can start an interview now.
-- Each group is newest first. The interview columns carry only session id, completion and state.
-- An Application reads as rejected before the expiry worker runs only by the rule of expiry.sql: its deadline
-- is strictly before now and no interview of it has completed or holds a stored answer or draft. One that
-- does is closed and evaluated by the interview timeout job, so it stays interview_eligible until then.
-- name: ListCandidateApplications :many
SELECT a.id, a.job_posting_id, jp.title AS job_posting_title, u.company_name, jp.location AS job_posting_location,
       a.status::text AS status, a.reject_reason, a.interview_deadline, a.created_at, a.updated_at,
       (jp.status NOT IN ('open', 'intake_closed') OR jp.interview_slot IS NULL OR (jp.status = 'intake_closed' AND a.status = 'pending'))::boolean AS posting_unavailable,
       statement_timestamp()::timestamptz AS read_at,
       i.id AS interview_id, i.completed_at AS interview_completed_at,
       i.evaluation_status AS interview_evaluation_status, i.end_reason AS interview_end_reason,
       EXISTS (
           SELECT 1 FROM public.interviews ri
           WHERE ri.application_id = a.id
             AND (ri.completed_at IS NOT NULL
                  OR EXISTS (SELECT 1 FROM public.conversation_turns ct WHERE ct.interview_id = ri.id)
                  OR EXISTS (SELECT 1 FROM public.answer_drafts d WHERE d.interview_id = ri.id))
       )::boolean AS interview_has_result
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.users u ON u.id = jp.recruiter_id
LEFT JOIN public.interviews i ON i.application_id = a.id
WHERE a.candidate_id = @candidate_id
  AND (cardinality(@statuses::text[]) = 0
       OR (CASE WHEN a.status = 'interview_eligible' AND a.interview_deadline < statement_timestamp()
                     AND NOT EXISTS (
                         SELECT 1 FROM public.interviews ri
                         WHERE ri.application_id = a.id
                           AND (ri.completed_at IS NOT NULL
                                OR EXISTS (SELECT 1 FROM public.conversation_turns ct WHERE ct.interview_id = ri.id)
                                OR EXISTS (SELECT 1 FROM public.answer_drafts d WHERE d.interview_id = ri.id)))
                 THEN 'rejected' ELSE a.status::text END) = ANY(@statuses::text[]))
ORDER BY CASE WHEN @sort::text = 'updated_desc' THEN a.updated_at END DESC,
         CASE WHEN @sort::text = 'updated_asc' THEN a.updated_at END ASC,
         CASE WHEN @sort::text = 'oldest' THEN a.created_at END ASC,
         CASE WHEN @sort::text = 'recent' THEN COALESCE(a.status = 'interview_eligible'
                  AND a.interview_deadline > statement_timestamp()
                  AND jp.status IN ('open', 'intake_closed')
                  AND jp.interview_slot IS NOT NULL, false) END DESC,
         a.created_at DESC, a.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountCandidateApplications :one
SELECT count(*) FROM public.applications a
WHERE a.candidate_id = @candidate_id
  AND (cardinality(@statuses::text[]) = 0
       OR (CASE WHEN a.status = 'interview_eligible' AND a.interview_deadline < statement_timestamp()
                     AND NOT EXISTS (
                         SELECT 1 FROM public.interviews ri
                         WHERE ri.application_id = a.id
                           AND (ri.completed_at IS NOT NULL
                                OR EXISTS (SELECT 1 FROM public.conversation_turns ct WHERE ct.interview_id = ri.id)
                                OR EXISTS (SELECT 1 FROM public.answer_drafts d WHERE d.interview_id = ri.id)))
                 THEN 'rejected' ELSE a.status::text END) = ANY(@statuses::text[]));

-- name: GetCandidateApplication :one
SELECT a.id, a.job_posting_id, jp.title AS job_posting_title, u.company_name, jp.location AS job_posting_location,
       a.status::text AS status, a.reject_reason, a.interview_deadline, a.created_at,
       (jp.status NOT IN ('open', 'intake_closed') OR jp.interview_slot IS NULL OR (jp.status = 'intake_closed' AND a.status = 'pending'))::boolean AS posting_unavailable,
       statement_timestamp()::timestamptz AS read_at,
       i.id AS interview_id, i.completed_at AS interview_completed_at,
       i.evaluation_status AS interview_evaluation_status, i.end_reason AS interview_end_reason,
       EXISTS (
           SELECT 1 FROM public.interviews ri
           WHERE ri.application_id = a.id
             AND (ri.completed_at IS NOT NULL
                  OR EXISTS (SELECT 1 FROM public.conversation_turns ct WHERE ct.interview_id = ri.id)
                  OR EXISTS (SELECT 1 FROM public.answer_drafts d WHERE d.interview_id = ri.id))
       )::boolean AS interview_has_result,
       a.cv_path
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.users u ON u.id = jp.recruiter_id
LEFT JOIN public.interviews i ON i.application_id = a.id
WHERE a.id = @id AND a.candidate_id = @candidate_id;

-- What the posting published, for the Candidate who applied to it. It is read through their Application,
-- so it stays readable after intake closes and the posting leaves the job board.
-- name: GetCandidatePosting :one
SELECT jp.jd_id, jp.id AS job_posting_id, jp.target_question_count, jp.interview_duration, jp.interview_window_hours, jd.raw_text, jd.content_path,
       -- What the interview will ask: the whole bank, or the posting's question target out of a larger one.
       LEAST((SELECT count(*) FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id),
             NULLIF(jp.target_question_count, 0))::int AS question_count
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
WHERE a.id = @id AND a.candidate_id = @candidate_id;

-- The bank and the scored metrics, read as the interview reads them, to count what it will ask.
-- name: ListPostingBankMetrics :many
SELECT cq.id,
       COALESCE(array_agg(DISTINCT rc.metric_id) FILTER (WHERE rc.metric_id IS NOT NULL), '{}')::uuid[] AS metric_ids
FROM public.core_questions cq
LEFT JOIN public.rubric_criteria rc ON rc.rubric_id = cq.rubric_id
WHERE cq.jd_id = @jd_id
GROUP BY cq.id
ORDER BY cq.id;

-- name: ListPostingScoredMetrics :many
SELECT m.id
FROM public.metrics m
WHERE NOT EXISTS (SELECT 1 FROM public.metrics_percentage w WHERE w.job_posting_id = @job_posting_id)
   OR EXISTS (SELECT 1 FROM public.metrics_percentage w
              WHERE w.job_posting_id = @job_posting_id AND w.metric_id = m.id AND w.percentage > 0)
ORDER BY m.id;

-- name: ListCandidatePostingRequirements :many
SELECT name, target, type::text AS type
FROM public.requirements
WHERE jd_id = @jd_id
ORDER BY name, id;
