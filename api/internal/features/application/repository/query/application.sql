-- CV screening of Applications. The Recruiter reaches an Application only through a Job Posting
-- they own (job_postings.recruiter_id); someone else's posting is not found.

-- The row lock serializes CV decisions on one posting, so two approvals at once cannot both pass the
-- interview_slot check. Applications are counted by a later statement, after the lock is held.
-- NO KEY UPDATE still conflicts with the FOR UPDATE of posting edits, but not with the key-share
-- lock that inserting an Application takes, so submissions are not held up by screening.
-- name: LockOwnedPosting :one
SELECT status::text AS status, interview_slot, interview_slot_price, title
FROM public.job_postings
WHERE id = @id AND recruiter_id = @recruiter_id
FOR NO KEY UPDATE;

-- interview_deadline is set only by CV approval, so it marks every Application ever approved.
-- name: CountCVApprovals :one
SELECT (count(*) + (SELECT jp.erased_interviews FROM public.job_postings jp WHERE jp.id = @job_posting_id))::bigint
FROM public.applications
WHERE job_posting_id = @job_posting_id AND interview_deadline IS NOT NULL;

-- statement_timestamp(), not now(): now() is the transaction start, before any wait for the posting
-- lock, and would shorten the Candidate's window by that wait. The window is the posting's own.
-- name: ApproveCV :one
UPDATE public.applications AS a
SET status = 'interview_eligible', interview_deadline = statement_timestamp() + make_interval(hours => (
        SELECT jp.interview_window_hours FROM public.job_postings jp WHERE jp.id = @job_posting_id)),
    updated_at = statement_timestamp()
WHERE a.id = @id AND a.job_posting_id = @job_posting_id AND a.status = 'pending'
RETURNING a.id, a.job_posting_id, a.status::text AS status, a.interview_deadline, a.reject_reason, a.updated_at;

-- name: RejectCV :one
UPDATE public.applications
SET status = 'rejected', reject_reason = sqlc.narg(reject_reason), updated_at = statement_timestamp(), decided_at = statement_timestamp()
WHERE id = @id AND job_posting_id = @job_posting_id AND status = 'pending'
RETURNING id, job_posting_id, status::text AS status, interview_deadline, reject_reason, updated_at;

-- Checked before the capacity rule, so a missing or already screened Application gets its own
-- error even when the posting is full.
-- name: LockApplication :one
SELECT status::text AS status
FROM public.applications
WHERE id = @id AND job_posting_id = @job_posting_id
FOR UPDATE;

-- name: GetCandidateEligibility :one
SELECT id, job_posting_id, status::text AS status, interview_deadline,
       COALESCE(interview_deadline > now(), false)::boolean AS within_deadline
FROM public.applications
WHERE id = @id AND candidate_id = @candidate_id;

-- The Recruiter's Application list. It joins job_postings, so an Application is reachable only
-- through a posting the caller owns. No column here points at the CV file, a transcript or a
-- recording: evidence is reached through Application Detail only.
-- Every filter is optional (a NULL argument turns it off). search is a LIKE pattern the service
-- has already escaped.
-- name: ListRecruiterApplications :many
SELECT a.id, a.job_posting_id, jp.title AS job_posting_title, a.status::text AS status, a.created_at,
       u.id AS candidate_id, u.name AS candidate_name, u.email AS candidate_email, u.image AS candidate_image,
       COALESCE(a.status = 'interview_eligible' AND a.interview_deadline > now(), false)::boolean AS interview_eligible,
       a.interview_deadline, a.reject_reason, a.updated_at
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.users u ON u.id = a.candidate_id
WHERE jp.recruiter_id = @recruiter_id
  AND (sqlc.narg(job_posting_id)::uuid IS NULL OR a.job_posting_id = sqlc.narg(job_posting_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR a.status::text = sqlc.narg(status)::text)
  AND (NOT sqlc.arg(with_interview)::boolean OR EXISTS (
      SELECT 1 FROM public.interviews i WHERE i.application_id = a.id AND i.completed_at IS NOT NULL
  ))
  AND (sqlc.narg(search)::text IS NULL
       OR public.unaccent(u.name) ILIKE '%' || public.unaccent(sqlc.narg(search)::text) || '%'
       OR u.email ILIKE '%' || sqlc.narg(search)::text || '%')
ORDER BY
  CASE a.status::text
    WHEN 'interview_eligible' THEN 1
    WHEN 'interviewed' THEN 2
    WHEN 'pending' THEN 3
    WHEN 'approved' THEN 4
    WHEN 'rejected' THEN 5
    ELSE 6
  END ASC,
  a.created_at DESC,
  a.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- Same joins and filters as the list, so a row the list cannot show is not counted either.
-- name: CountRecruiterApplications :one
SELECT count(*)
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.users u ON u.id = a.candidate_id
WHERE jp.recruiter_id = @recruiter_id
  AND (sqlc.narg(job_posting_id)::uuid IS NULL OR a.job_posting_id = sqlc.narg(job_posting_id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR a.status::text = sqlc.narg(status)::text)
  AND (NOT sqlc.arg(with_interview)::boolean OR EXISTS (
      SELECT 1 FROM public.interviews i WHERE i.application_id = a.id AND i.completed_at IS NOT NULL
  ))
  AND (sqlc.narg(search)::text IS NULL
       OR public.unaccent(u.name) ILIKE '%' || public.unaccent(sqlc.narg(search)::text) || '%'
       OR u.email ILIKE '%' || sqlc.narg(search)::text || '%');

-- name: CountPendingRecruiterApplications :one
SELECT count(*)
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE jp.recruiter_id = @recruiter_id AND a.status = 'pending';

-- One Application for Application Detail: the list columns, the CV storage key (cv_path, read by the
-- service and never returned), the posting status and capacity, and how many Applications of the
-- posting were ever CV-approved (the same definition as CountCVApprovals). Ownership is part of the
-- filter; the caller separates "not yours" from "not on this posting" with IsPostingOwned.
-- final_opens_at is MAX(interview_deadline) over the posting's Applications: the moment the Recruiter
-- may decide (KAN-115). interviews_awaiting counts the Applications still interview_eligible; with the
-- posting's intake closed, none left means the Recruiter need not wait for the deadline. The interview join attaches only a session whose role profile belongs to the
-- Application's Candidate, a guard on top of interviews.application_id.
-- name: GetRecruiterApplication :one
SELECT a.id, a.job_posting_id, jp.title AS job_posting_title, a.status::text AS status, a.created_at,
       u.id AS candidate_id, u.name AS candidate_name, u.email AS candidate_email, u.image AS candidate_image,
       COALESCE(a.status = 'interview_eligible' AND a.interview_deadline > now(), false)::boolean AS interview_eligible,
       a.interview_deadline, a.reject_reason, a.updated_at,
       a.cv_path,
       jp.status::text AS posting_status, jp.interview_slot, jp.interview_window_hours,
       -- Counts erased approvals too, like CountCVApprovals, so the detail and the capacity panel agree.
       ((SELECT count(*) FROM public.applications c
         WHERE c.job_posting_id = jp.id AND c.interview_deadline IS NOT NULL) + jp.erased_interviews)::bigint AS cv_approvals,
       statement_timestamp()::timestamptz AS db_now,
       (SELECT MAX(d.interview_deadline) FROM public.applications d
        WHERE d.job_posting_id = jp.id)::timestamptz AS final_opens_at,
       (SELECT count(*) FROM public.applications w
        WHERE w.job_posting_id = jp.id AND w.status = 'interview_eligible')::bigint AS interviews_awaiting,
       i.id AS interview_id, i.started_at AS interview_started_at, i.completed_at AS interview_completed_at,
       i.evaluation_status AS interview_evaluation_status, i.score AS interview_score, i.score_outcome AS interview_score_outcome,
       i.record_status AS interview_record_status, i.end_reason AS interview_end_reason
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.users u ON u.id = a.candidate_id
LEFT JOIN public.interviews i ON i.application_id = a.id
WHERE a.id = @id AND a.job_posting_id = @job_posting_id AND jp.recruiter_id = @recruiter_id;

-- The recruiter's final decision (KAN-115). The caller holds the posting lock and has read the
-- Application under its row lock; the guard keeps the write to an interviewed Application.
-- reject_reason is NULL on approval. statement_timestamp() as in the other screening writes.
-- name: SetApplicationDecision :execrows
UPDATE public.applications
SET status = sqlc.arg(status)::text::public.application_status,
    reject_reason = sqlc.narg(reject_reason), updated_at = statement_timestamp(), decided_at = statement_timestamp()
WHERE id = @id AND job_posting_id = @job_posting_id AND status = 'interviewed';

-- The moment the final decision opens: the latest interview deadline of the posting's Applications.
-- NULL when none has a deadline. db_now is the database clock, the same one the interview start and
-- the expiry pass use. interviews_awaiting counts the Applications still interview_eligible: with the
-- intake closed, none left opens the decision before opens_at. Read under the posting lock.
-- name: GetFinalReviewOpensAt :one
SELECT MAX(interview_deadline)::timestamptz AS opens_at, statement_timestamp()::timestamptz AS db_now,
       (count(*) FILTER (WHERE status = 'interview_eligible'))::bigint AS interviews_awaiting
FROM public.applications
WHERE job_posting_id = @job_posting_id;

-- Lets a list of one posting tell "not yours" (404) from "no Applications yet" ([]).
-- name: IsPostingOwned :one
SELECT EXISTS (
    SELECT 1 FROM public.job_postings WHERE id = @id AND recruiter_id = @recruiter_id
)::boolean AS owned;

-- Intake closes only from open. The caller holds the posting lock (LockOwnedPosting or
-- LockPostingByID), so the guard reads the status that the lock protects.
-- name: SetPostingIntakeClosed :execrows
UPDATE public.job_postings
SET status = 'intake_closed'
WHERE id = @id AND status = 'open';

-- Every pending Application of the posting is rejected when intake closes, in the same transaction
-- as the posting status change. statement_timestamp() for the same reason as ApproveCV.
-- name: RejectPendingApplications :many
UPDATE public.applications
SET status = 'rejected', reject_reason = @reject_reason, updated_at = statement_timestamp(), decided_at = statement_timestamp()
WHERE job_posting_id = @job_posting_id AND status = 'pending'
RETURNING id;

-- Counts the Applications of the posting that can still move (pending, interview_eligible,
-- interviewed). The terminal close needs none: with no live Application the posting is done, which
-- also covers a posting that never received one.
-- name: CountLiveApplications :one
SELECT count(*)::bigint AS live
FROM public.applications
WHERE job_posting_id = @job_posting_id AND status IN ('pending', 'interview_eligible', 'interviewed');

-- Locks the posting without the owner filter, for system callers that have no Recruiter.
-- name: LockPostingByID :one
SELECT status::text AS status
FROM public.job_postings
WHERE id = @id
FOR NO KEY UPDATE;

-- The terminal close: only from intake_closed, so a repeat or an open posting changes nothing.
-- name: SetPostingClosed :execrows
UPDATE public.job_postings
SET status = 'closed'
WHERE id = @id AND status = 'intake_closed';

-- The notice context of Applications (KAN-219): who receives an Application email and which posting it
-- is about. The recruiter is the posting owner. No CV, interview, score or storage column is read.
-- name: ListNoticeContexts :many
SELECT a.id AS application_id, a.job_posting_id, jp.title AS posting_title,
       u.name AS candidate_name, u.email AS candidate_email,
       r.email AS recruiter_email, a.interview_deadline, a.status::text AS status
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
JOIN public.users u ON u.id = a.candidate_id
JOIN public.users r ON r.id = jp.recruiter_id
WHERE a.id = ANY(@ids::uuid[]);

-- The posting notice context (state-change emails): the posting title and the Recruiter who owns it. No
-- application, CV, interview or storage column is read.
-- name: ListPostingNoticeContexts :many
SELECT jp.id AS posting_id, jp.title, r.email AS recruiter_email
FROM public.job_postings jp
JOIN public.users r ON r.id = jp.recruiter_id
WHERE jp.id = ANY(@ids::uuid[]);

-- Claims the Applications to remind about the interview deadline: still waiting for the interview, deadline
-- in the future but no later than @until, not reminded yet. Marking and selecting are one statement, and
-- SKIP LOCKED passes rows another pass holds, so an Application is returned to one caller once. The
-- reminder flag is not an Application change, so updated_at stays.
-- name: ClaimInterviewReminders :many
UPDATE public.applications a
SET interview_reminder_sent_at = statement_timestamp()
WHERE a.id IN (
    SELECT c.id
    FROM public.applications c
    WHERE c.status = 'interview_eligible'
      AND c.interview_reminder_sent_at IS NULL
      AND c.interview_deadline > sqlc.arg(now)::timestamptz
      AND c.interview_deadline <= sqlc.arg(until)::timestamptz
    ORDER BY c.interview_deadline
    FOR UPDATE SKIP LOCKED
)
RETURNING a.id;

-- Gives claimed Applications back, so the next pass reminds them. The service calls it for the Applications
-- whose reminder the mail queue could not take.
-- name: ReleaseInterviewReminders :exec
UPDATE public.applications
SET interview_reminder_sent_at = NULL
WHERE id = ANY(@ids::uuid[]);

-- Gives a failed evaluation of the Recruiter's own posting its attempts back, so the System Handler grades
-- it again. No row: nothing failed, or the posting is somebody else's.
-- name: ResetFailedEvaluation :execrows
UPDATE public.interviews i
SET evaluation_attempts = 0, evaluation_claimed_at = NULL
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE i.application_id = a.id AND a.id = @application_id AND jp.id = @posting_id
  AND jp.recruiter_id = @recruiter_id AND i.completed_at IS NOT NULL AND i.evaluation_status = 'failed';

-- name: GetOwnApplicationPosting :one
SELECT a.job_posting_id, jp.recruiter_id
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE a.id = @id AND a.candidate_id = @candidate_id;

-- A started, unfinished interview: its room is open and recording.
-- name: HasRunningInterview :one
SELECT EXISTS (
    SELECT 1 FROM public.interviews
    WHERE application_id = @application_id AND completed_at IS NULL
) AS running;

-- name: SetApplicationWithdrawn :execrows
UPDATE public.applications
SET status = 'withdrawn', updated_at = statement_timestamp()
WHERE id = @id AND status IN ('pending', 'interview_eligible', 'interviewed');

-- name: RecruiterOwnsApplication :one
SELECT EXISTS (
    SELECT 1 FROM public.applications a
    JOIN public.job_postings jp ON jp.id = a.job_posting_id
    WHERE a.id = @application_id AND jp.id = @posting_id AND jp.recruiter_id = @recruiter_id
) AS owns;
