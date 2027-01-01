-- Every filter is optional: a NULL argument disables it. The date window is [created_from, created_to).
-- A pending posting the Recruiter is still preparing is not in the review queue; submission
-- needs a non-empty bank, and removing the last question withdraws it.
-- name: ListPostings :many
SELECT jp.id, jp.title, jp.status::text AS status, jp.created_at, jp.updated_at,
       jp.submission_count, jp.last_reject_reason,
       u.id AS recruiter_id, u.name AS recruiter_name, u.email AS recruiter_email
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
WHERE (jp.status <> 'pending' OR jp.review_submitted)
  AND (sqlc.narg(status)::text IS NULL OR jp.status::text = sqlc.narg(status)::text)
  AND (sqlc.narg(recruiter_id)::uuid IS NULL OR jp.recruiter_id = sqlc.narg(recruiter_id)::uuid)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR jp.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR jp.created_at < sqlc.narg(created_to)::timestamptz)
ORDER BY jp.updated_at DESC, jp.created_at DESC, jp.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountPostings :one
SELECT count(*)
FROM public.job_postings jp
WHERE (jp.status <> 'pending' OR jp.review_submitted)
  AND (sqlc.narg(status)::text IS NULL OR jp.status::text = sqlc.narg(status)::text)
  AND (sqlc.narg(recruiter_id)::uuid IS NULL OR jp.recruiter_id = sqlc.narg(recruiter_id)::uuid)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR jp.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR jp.created_at < sqlc.narg(created_to)::timestamptz);

-- last_reject_rule_ids are the rules of the latest rejection on record; job_postings.reject_rule_ids only holds
-- those of the active one, which a resubmission clears. Empty for rejections made before the policy.
-- name: GetPosting :one
SELECT jp.id, jp.jd_id, jp.title, jp.status::text AS status, jp.reject_reason, jp.last_reject_reason, jp.submission_count,
       jp.reject_rule_ids,
       COALESCE((SELECT d.rule_ids FROM public.posting_moderation_decisions d
                 WHERE d.job_posting_id = jp.id AND d.decision = 'rejected'
                 ORDER BY d.created_at DESC, d.id DESC LIMIT 1), '{}')::text[] AS last_reject_rule_ids,
       jp.policy_accepted_version, jp.policy_accepted_at,
       jp.location, jp.employment_type,
       jp.salary_min, jp.salary_max, jp.salary_currency, jp.interview_slot, jp.interview_duration, jp.interview_window_hours, jp.early_stop_run, jp.created_at, jp.updated_at,
       u.id AS recruiter_id, u.name AS recruiter_name, u.email AS recruiter_email,
       jp.required_avatar_id, a.name AS avatar_name,
       jp.required_voice_id, v.name AS voice_name, COALESCE(jd.content_path, '')::text AS content_path,
       jd.raw_text, jp.review_submitted, u.company_name, u.company_website, lower(l.name)::text AS seniority_level,
       COALESCE(jd.refinement_note, '')::text AS refinement_note,
       (SELECT count(*) FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id) AS core_question_count,
       (SELECT count(*) FROM public.core_questions cq LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
        WHERE cq.jd_id = jp.jd_id AND NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = jp.recruiter_id)
           AND NOT cq.answer_review_needed
           AND cq.expected_answer IS NOT NULL AND cq.expected_answer ~ '\S'
           AND char_length(cq.expected_answer) <= @max_runes::int
           AND cardinality(regexp_split_to_array(btrim(cq.expected_answer), '\s+')) <= @max_words::int)) AS grading_incomplete_count,
       EXISTS (SELECT 1 FROM public.metrics_percentage mp WHERE mp.job_posting_id = jp.id) AS weights_configured
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
JOIN public.levels l ON l.id = jd.level_id
LEFT JOIN public.avatars a ON a.id = jp.required_avatar_id
LEFT JOIN public.voices v ON v.id = jp.required_voice_id
WHERE jp.id = @id;

-- Approval (KAN-331): the decision runs in one transaction that first locks the posting row, the lock a
-- Recruiter's bank edit holds, so an edit and an approval run one after the other. Everything the decision
-- reads from other tables is read by the statements after the lock.
-- name: LockPostingForDecision :one
SELECT jd_id, recruiter_id, status::text AS status, review_submitted, submission_count
FROM public.job_postings
WHERE id = @id
FOR UPDATE;

-- The readiness rule: keep identical to the copies in questionbank and jobposting.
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

-- The status guard sits in the same statement, so two admins deciding at once cannot both win.
-- Only a submitted posting can be decided. Approval also needs a non-empty core-question bank: the
-- bank is locked once the posting is approved, so approving an empty one would leave the posting
-- with nothing to interview from.
-- name: DecidePosting :execrows
UPDATE public.job_postings
SET status = sqlc.arg(new_status)::text::public.job_posting_status,
    reject_reason = sqlc.narg(reject_reason)::text,
    reject_rule_ids = CASE
        WHEN sqlc.arg(new_status)::text = 'rejected' THEN sqlc.arg(reject_rule_ids)::text[]
        ELSE '{}'
    END,
    last_reject_reason = CASE
        WHEN sqlc.arg(new_status)::text = 'rejected' THEN sqlc.narg(reject_reason)::text
        ELSE last_reject_reason
    END,
    review_submitted = (sqlc.arg(new_status)::text <> 'rejected'),
    review_withdrawn_at = NULL
WHERE job_postings.id = @id AND job_postings.status = 'pending' AND review_submitted
  AND (sqlc.arg(new_status)::text <> 'open'
       OR (EXISTS (SELECT 1 FROM public.core_questions cq WHERE cq.jd_id = job_postings.jd_id)
           AND (SELECT count(*) FROM public.core_questions cq WHERE cq.jd_id = job_postings.jd_id) <= 100));

-- The history row of a decision, written in the transaction that made it. Runs after DecidePosting, under the
-- posting lock: submission_count cannot change in between. The AI review it names is the latest one of the
-- submission the Admin decided, or none.
-- name: RecordDecision :exec
INSERT INTO public.posting_moderation_decisions
    (job_posting_id, admin_id, decision, rule_ids, reason, policy_version, submission_count, ai_review_id)
SELECT jp.id, sqlc.narg(admin_id)::uuid, sqlc.arg(decision)::text, sqlc.arg(rule_ids)::text[], sqlc.narg(reason)::text,
       sqlc.arg(policy_version)::text, jp.submission_count,
       (SELECT r.id FROM public.posting_ai_reviews r
        WHERE r.job_posting_id = jp.id AND r.submission_count = jp.submission_count
        ORDER BY r.created_at DESC, r.id DESC LIMIT 1)
FROM public.job_postings jp
WHERE jp.id = @id;

-- submission_count is the one of the posting the AI read, not the current one: the Recruiter can resubmit while
-- the AI is still working.
-- name: InsertAIReview :one
INSERT INTO public.posting_ai_reviews (job_posting_id, submission_count, policy_version, result, requested_by)
VALUES (@job_posting_id, @submission_count, @policy_version, @result, sqlc.narg(requested_by)::uuid)
RETURNING created_at;

-- name: GetLatestAIReview :one
SELECT result, created_at
FROM public.posting_ai_reviews
WHERE job_posting_id = @job_posting_id AND submission_count = @submission_count
ORDER BY created_at DESC, id DESC
LIMIT 1;

-- name: ListReviewRequirements :many
SELECT name, target, type::text AS type FROM public.requirements WHERE jd_id = @jd_id ORDER BY name, id;

-- name: ListReviewQuestions :many
SELECT cq.id, cq.content, cq.expected_answer, cq.rubric_id, r.name AS rubric_name, cq.admin_comment,
       NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid)
            AND NOT cq.answer_review_needed
           AND cq.expected_answer IS NOT NULL AND cq.expected_answer ~ '\S'
            AND char_length(cq.expected_answer) <= @max_runes::int
            AND cardinality(regexp_split_to_array(btrim(cq.expected_answer), '\s+')) <= @max_words::int) AS grading_incomplete
FROM public.core_questions cq
LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
WHERE cq.jd_id = @jd_id
ORDER BY cq.id ASC;

-- name: SetQuestionAdminComment :execrows
UPDATE public.core_questions cq
SET admin_comment = sqlc.narg(admin_comment)::text,
    admin_commented_at = CASE WHEN sqlc.narg(admin_comment)::text IS NULL THEN NULL ELSE NOW() END
FROM public.job_postings jp
WHERE cq.id = @question_id
  AND cq.jd_id = jp.jd_id
  AND jp.id = @posting_id
  -- Admin comments belong to the review: only a posting that is waiting for a decision takes one.
  AND jp.status = 'pending';

-- name: CountCoreQuestions :one
SELECT count(*) FROM public.core_questions WHERE jd_id = @jd_id;
