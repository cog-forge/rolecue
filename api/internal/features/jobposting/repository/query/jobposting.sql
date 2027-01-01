-- A Job Posting is the Recruiter's company JD: job_descriptions has no owner column, so every
-- read and write goes through job_postings.recruiter_id. Another Recruiter's posting is not found.

-- name: GetLevelIDByName :one
-- The built-in levels, or one the recruiter added to their own account (never another account's).
SELECT id FROM public.levels
WHERE lower(name) = lower(@name::text)
  AND (owner_id IS NULL OR owner_id = @owner_id::uuid)
ORDER BY (owner_id IS NULL) DESC, id
LIMIT 1;

-- content_path is the storage key of the JD PDF, NULL for a JD the Recruiter typed; raw_text is the JD text.
-- name: InsertJobDescription :one
INSERT INTO public.job_descriptions (content_path, raw_text, level_id, refinement_note)
VALUES (@content_path, @raw_text, @level_id, @refinement_note)
RETURNING id;

-- name: InsertRequirements :exec
INSERT INTO public.requirements (jd_id, name, target, type)
SELECT @jd_id::uuid, unnest(@names::text[]), unnest(@targets::text[]),
       unnest(@types::text[])::public.requirement_type;

-- name: DeleteRequirements :exec
DELETE FROM public.requirements WHERE jd_id = @jd_id;

-- name: UpdateJDLevel :exec
UPDATE public.job_descriptions SET level_id = @level_id WHERE id = @id;

-- name: InsertJobPosting :one
INSERT INTO public.job_postings (
    jd_id, recruiter_id, title, location, employment_type, salary_min, salary_max, salary_currency,
    interview_duration, interview_window_hours, target_question_count, early_stop_run, required_avatar_id, required_voice_id
)
VALUES (
    @jd_id, @recruiter_id, @title, sqlc.narg(location), sqlc.narg(employment_type), sqlc.narg(salary_min),
    sqlc.narg(salary_max), @salary_currency, sqlc.narg(interview_duration), @interview_window_hours, sqlc.narg(target_question_count), sqlc.narg(early_stop_run), @required_avatar_id, @required_voice_id
)
RETURNING id, created_at, updated_at;

-- An avatar belongs to its owner through inventories.user_id. No row means not owned.
-- name: OwnedAvatarName :one
SELECT a.name
FROM public.avatars a
JOIN public.inventories i ON i.id = a.inventory_id
WHERE a.id = @avatar_id AND i.user_id = @user_id;

-- No row means the voice is missing or inactive. FOR SHARE holds the voice until the posting is
-- written: an Admin deactivating or deleting it locks the row FOR UPDATE, so either the Admin waits
-- and then counts this posting as a reference, or this check waits and sees the voice inactive.
-- name: ActiveVoiceName :one
SELECT name FROM public.voices WHERE id = @id AND is_active FOR SHARE;

-- name: GetOwnedPosting :one
SELECT jp.id, jp.jd_id, jp.title, jp.status::text AS status, jp.reject_reason, jp.reject_rule_ids, jp.location, jp.employment_type,
       jp.salary_min, jp.salary_max, jp.salary_currency, jp.interview_slot, jp.interview_duration, jp.interview_window_hours, jp.target_question_count, jp.early_stop_run, jp.created_at, jp.updated_at,
       jp.required_avatar_id, a.name AS avatar_name, jp.required_voice_id, v.name AS voice_name,
       jd.content_path, jd.raw_text, COALESCE(jd.refinement_note, '')::text AS refinement_note, lower(l.name) AS level_name,
       jp.review_submitted, jp.review_withdrawn_at,
       (SELECT count(*) FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id) AS core_question_count
FROM public.job_postings jp
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
JOIN public.levels l ON l.id = jd.level_id
LEFT JOIN public.avatars a ON a.id = jp.required_avatar_id
LEFT JOIN public.voices v ON v.id = jp.required_voice_id
WHERE jp.id = @id AND jp.recruiter_id = @recruiter_id;

-- name: ListRequirements :many
SELECT name, target, type::text AS type
FROM public.requirements
WHERE jd_id = @jd_id
ORDER BY name, id;

-- Every filter is optional: a NULL argument disables it. The search matches the title.
-- name: ListOwnedPostings :many
SELECT jp.id, jp.title, jp.status::text AS status, jp.reject_reason, jp.location, jp.employment_type,
       jp.interview_slot, jp.target_question_count, jp.created_at, jp.updated_at, jp.review_submitted, jp.review_withdrawn_at,
       (SELECT count(*) FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id) AS core_question_count
FROM public.job_postings jp
WHERE jp.recruiter_id = @recruiter_id
  AND (sqlc.narg(statuses)::text[] IS NULL OR jp.status::text = ANY(sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(search)::text IS NULL OR jp.title ILIKE '%' || sqlc.narg(search)::text || '%')
  AND (sqlc.narg(funded)::boolean IS NULL OR (jp.interview_slot IS NOT NULL) = sqlc.narg(funded)::boolean)
  AND (sqlc.narg(review_submitted)::boolean IS NULL OR jp.review_submitted = sqlc.narg(review_submitted)::boolean)
  AND (sqlc.narg(withdrawn)::boolean IS NULL OR (jp.review_withdrawn_at IS NOT NULL AND NOT jp.review_submitted) = sqlc.narg(withdrawn)::boolean)
ORDER BY
  CASE WHEN @sort::text = 'updated_asc' THEN jp.updated_at END ASC,
  CASE WHEN @sort::text = 'created_asc' THEN jp.created_at END ASC,
  CASE WHEN @sort::text = 'created_desc' THEN jp.created_at END DESC,
  CASE WHEN @sort::text = 'title_asc' THEN lower(jp.title) END ASC,
  CASE WHEN @sort::text = 'title_desc' THEN lower(jp.title) END DESC,
  jp.updated_at DESC, jp.created_at DESC, jp.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountOwnedPostings :one
SELECT count(*)
FROM public.job_postings jp
WHERE jp.recruiter_id = @recruiter_id
  AND (sqlc.narg(statuses)::text[] IS NULL OR jp.status::text = ANY(sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(search)::text IS NULL OR jp.title ILIKE '%' || sqlc.narg(search)::text || '%')
  AND (sqlc.narg(funded)::boolean IS NULL OR (jp.interview_slot IS NOT NULL) = sqlc.narg(funded)::boolean)
  AND (sqlc.narg(review_submitted)::boolean IS NULL OR jp.review_submitted = sqlc.narg(review_submitted)::boolean)
  AND (sqlc.narg(withdrawn)::boolean IS NULL OR (jp.review_withdrawn_at IS NOT NULL AND NOT jp.review_submitted) = sqlc.narg(withdrawn)::boolean);

-- The row lock serializes an edit with an Admin decision and with question-bank generation, which
-- locks the same row before saving. Anything read from other tables must be read by a later
-- statement: one that waited for the lock still sees those tables as they were when it started.
-- name: LockOwnedPosting :one
SELECT jp.jd_id, jp.status::text AS status, jp.salary_min, jp.salary_max, jp.required_voice_id, jp.required_avatar_id,
       jp.review_submitted, jp.early_stop_run, jp.target_question_count, jp.interview_duration
FROM public.job_postings jp
WHERE jp.id = @id AND jp.recruiter_id = @recruiter_id
FOR UPDATE;

-- name: GetJDLevelName :one
SELECT lower(l.name) AS level_name
FROM public.job_descriptions jd
JOIN public.levels l ON l.id = jd.level_id
WHERE jd.id = @id;

-- name: CountCoreQuestions :one
SELECT count(*) FROM public.core_questions WHERE jd_id = @jd_id;

-- The readiness rule (KAN-331): every question needs a rubric that is active and permitted for the posting's
-- owner, and an expected answer that is not blank and within the bounds. Keep identical to
-- questionbank/repository/query/questionbank.sql and the moderation copy.
-- name: CountIncompleteGrading :one
SELECT count(*)::int
FROM public.core_questions cq
LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
WHERE cq.jd_id = @jd_id
  AND NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid)
           AND NOT cq.answer_review_needed
           AND cq.expected_answer IS NOT NULL AND cq.expected_answer ~ '\S'
           AND char_length(cq.expected_answer) <= @max_runes::int
           AND cardinality(regexp_split_to_array(btrim(cq.expected_answer), '\s+')) <= @max_words::int);

-- A rejected posting never opened, so no interview references its questions.
-- name: DeleteCoreQuestions :exec
DELETE FROM public.core_questions WHERE jd_id = @jd_id;

-- name: DeleteSomeCoreQuestions :exec
DELETE FROM public.core_questions WHERE jd_id = @jd_id AND id = ANY(@ids::uuid[]);

-- name: ListOwnedQuestions :many
SELECT cq.id, cq.content
FROM public.core_questions cq
JOIN public.job_postings jp ON jp.jd_id = cq.jd_id
WHERE jp.id = @id AND jp.recruiter_id = @recruiter_id
ORDER BY cq.id;

-- name: UpdateJDDocument :exec
UPDATE public.job_descriptions SET content_path = @content_path, raw_text = @raw_text WHERE id = @id;

-- name: UpdatePosting :exec
UPDATE public.job_postings SET
    title = CASE WHEN sqlc.arg(set_title)::boolean THEN sqlc.arg(title)::text ELSE title END,
    location = CASE WHEN sqlc.arg(set_location)::boolean THEN sqlc.narg(location)::text ELSE location END,
    employment_type = CASE WHEN sqlc.arg(set_employment_type)::boolean THEN sqlc.narg(employment_type)::text ELSE employment_type END,
    salary_min = CASE WHEN sqlc.arg(set_salary_min)::boolean THEN sqlc.narg(salary_min)::integer ELSE salary_min END,
    salary_max = CASE WHEN sqlc.arg(set_salary_max)::boolean THEN sqlc.narg(salary_max)::integer ELSE salary_max END,
    salary_currency = CASE WHEN sqlc.arg(set_salary_currency)::boolean THEN sqlc.arg(salary_currency)::text ELSE salary_currency END,
    interview_duration = CASE WHEN sqlc.arg(set_interview_duration)::boolean THEN sqlc.narg(interview_duration)::integer ELSE interview_duration END,
    interview_window_hours = CASE WHEN sqlc.arg(set_interview_window_hours)::boolean THEN sqlc.arg(interview_window_hours)::integer ELSE interview_window_hours END,
    target_question_count = CASE WHEN sqlc.arg(set_target_question_count)::boolean THEN sqlc.narg(target_question_count)::integer ELSE target_question_count END,
    early_stop_run = CASE WHEN sqlc.arg(set_early_stop_run)::boolean THEN sqlc.narg(early_stop_run)::integer ELSE early_stop_run END,
    required_avatar_id = CASE WHEN sqlc.arg(set_avatar)::boolean THEN sqlc.narg(required_avatar_id)::uuid ELSE required_avatar_id END,
    required_voice_id = CASE WHEN sqlc.arg(set_voice)::boolean THEN sqlc.narg(required_voice_id)::uuid ELSE required_voice_id END,
    review_withdrawn_at = CASE WHEN status = 'pending' AND review_submitted THEN NOW() ELSE review_withdrawn_at END,
    review_submitted = CASE WHEN status = 'pending' AND review_submitted THEN false ELSE review_submitted END
WHERE id = @id AND recruiter_id = @recruiter_id AND status IN ('pending', 'rejected');

-- Sends a prepared posting to the Admin queue; a rejected posting's active reject_reason and the rules it
-- cites are cleared while last_reject_reason is preserved for Admin resubmission context. Every submission
-- records the version of the Job Posting Policy the Recruiter accepted with it.
-- Called only after LockOwnedPosting and the bank and presentation checks.
-- name: SubmitPosting :exec
UPDATE public.job_postings
SET status = 'pending',
    reject_reason = NULL,
    reject_rule_ids = '{}',
    policy_accepted_at = NOW(),
    policy_accepted_version = @policy_version::text,
    review_submitted = true,
    review_withdrawn_at = NULL,
    submission_count = submission_count + 1,
    submitted_fingerprint = @fingerprint::text
WHERE id = @id AND recruiter_id = @recruiter_id;

-- Everything an Admin judges in a posting, as one hash, with the hash of the last submission beside it.
-- Admin comments are the Admin's words, not the posting's, so they are left out.
-- name: GetPostingFingerprint :one
SELECT md5(concat_ws('|',
         jp.title, jp.location, jp.employment_type, jp.salary_min, jp.salary_max,
         jp.interview_duration, jp.interview_window_hours, jp.target_question_count, jp.early_stop_run,
         jp.required_avatar_id, jp.required_voice_id,
         jd.content_path, jd.raw_text, jd.refinement_note,
         (SELECT string_agg(concat_ws('|', r.name, r.target, r.type), ';' ORDER BY r.name, r.target)
            FROM public.requirements r WHERE r.jd_id = jp.jd_id),
         (SELECT string_agg((to_jsonb(cq) - 'admin_comment')::text, ';' ORDER BY cq.id)
            FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id)
       ))::text AS current,
       COALESCE(jp.submitted_fingerprint, '')::text AS submitted
FROM public.job_postings jp
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
WHERE jp.id = @id;

-- The Recruiter takes a posting back out of the Admin queue. Called only after LockOwnedPosting.
-- name: WithdrawPosting :exec
UPDATE public.job_postings
SET review_submitted = false,
    review_withdrawn_at = NOW()
WHERE id = @id AND recruiter_id = @recruiter_id AND status = 'pending' AND review_submitted;

-- name: GetJDRefinementNote :one
SELECT COALESCE(refinement_note, '')::text AS refinement_note FROM public.job_descriptions WHERE id = @id;

-- name: UpdateJDRefinementNote :exec
UPDATE public.job_descriptions SET refinement_note = @refinement_note WHERE id = @id;

-- The addresses that review postings: Admin accounts that verified their email and are not locked.
-- name: ListAdminRecipients :many
SELECT email
FROM public.users
WHERE role = 'admin' AND email_verified AND NOT COALESCE(is_locked, false)
ORDER BY email;

-- The posting title and its owner's name, for the email to the Admins. No JD or question column is read.
-- name: GetSubmissionContext :one
SELECT jp.title, u.name AS recruiter_name
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
WHERE jp.id = @id;

-- Discarding a posting that never opened. The row lock makes a concurrent Admin approval wait and then find
-- nothing to decide. applied is belt and braces: only an open posting takes applications.
-- name: LockPostingForDelete :one
SELECT jp.jd_id, jp.status::text AS status,
       EXISTS (SELECT 1 FROM public.applications a WHERE a.job_posting_id = jp.id)::boolean AS applied
FROM public.job_postings jp
WHERE jp.id = @id AND jp.recruiter_id = @recruiter_id
FOR UPDATE OF jp;

-- name: DeletePostingMetrics :exec
DELETE FROM public.metrics_percentage WHERE job_posting_id = @job_posting_id;

-- name: DeletePosting :exec
DELETE FROM public.job_postings WHERE id = @id;

-- name: DeletePostingCoreQuestions :exec
DELETE FROM public.core_questions WHERE jd_id = @jd_id;

-- name: DeletePostingRequirements :exec
DELETE FROM public.requirements WHERE jd_id = @jd_id;

-- name: DeletePostingJobDescription :one
DELETE FROM public.job_descriptions WHERE id = @id
RETURNING content_path;
