-- The Candidate's own session history, newest first. The Candidate is taken through the role profile of
-- a practice session or the Application of a recruitment session, so another Candidate's sessions never match. The interview_type
-- filter, the role_profile_id filter and the start range (from inclusive, to exclusive) are optional: a NULL argument disables each of them. The order ends on the id so a page boundary never splits or repeats rows.
-- The repository blanks the score of recruitment rows: a Candidate never sees a recruitment score.
-- Only list columns are selected; questions, turns, feedback and the recording path are never read here.
-- name: ListCandidateInterviews :many
SELECT i.id,
       i.type::text AS type,
       i.started_at,
       i.completed_at,
       i.end_reason,
       i.evaluation_status,
       i.score,
       i.score_outcome,
       rp.title AS role_profile_title,
       jp.title AS job_posting_title,
       i.application_id,
       i.focus_item_id
FROM public.interviews i
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
LEFT JOIN public.applications a ON a.id = i.application_id
LEFT JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE COALESCE(rp.candidate_id, a.candidate_id) = @candidate_id
  AND (sqlc.narg(interview_type)::text IS NULL OR i.type::text = sqlc.narg(interview_type)::text)
  AND (sqlc.narg(role_profile_id)::uuid IS NULL OR i.role_profile_id = sqlc.narg(role_profile_id)::uuid)
  AND (sqlc.narg(started_from)::timestamptz IS NULL OR i.started_at >= sqlc.narg(started_from)::timestamptz)
  AND (sqlc.narg(started_to)::timestamptz IS NULL OR i.started_at < sqlc.narg(started_to)::timestamptz)
ORDER BY i.started_at DESC, i.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountCandidateInterviews :one
SELECT count(*)::bigint AS total
FROM public.interviews i
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
LEFT JOIN public.applications a ON a.id = i.application_id
WHERE COALESCE(rp.candidate_id, a.candidate_id) = @candidate_id
  AND (sqlc.narg(interview_type)::text IS NULL OR i.type::text = sqlc.narg(interview_type)::text)
  AND (sqlc.narg(role_profile_id)::uuid IS NULL OR i.role_profile_id = sqlc.narg(role_profile_id)::uuid)
  AND (sqlc.narg(started_from)::timestamptz IS NULL OR i.started_at >= sqlc.narg(started_from)::timestamptz)
  AND (sqlc.narg(started_to)::timestamptz IS NULL OR i.started_at < sqlc.narg(started_to)::timestamptz);

-- The Candidate's practice sessions grouped by Role Profile, the most recently practised first. The start range works
-- as in ListCandidateInterviews and also bounds the counts and scores. best_score is the highest score of the group and
-- latest_score the score of its newest session; each is NULL when there is none (not evaluated, failed or withheld).
-- name: ListCandidatePracticeRoles :many
WITH sessions AS (
    SELECT i.role_profile_id, i.started_at, i.score,
           row_number() OVER (PARTITION BY i.role_profile_id ORDER BY i.started_at DESC, i.id DESC) AS position
    FROM public.interviews i
    JOIN public.role_profiles rp ON rp.id = i.role_profile_id
    WHERE rp.candidate_id = @candidate_id
      AND i.type = 'practice'
      AND (sqlc.narg(started_from)::timestamptz IS NULL OR i.started_at >= sqlc.narg(started_from)::timestamptz)
      AND (sqlc.narg(started_to)::timestamptz IS NULL OR i.started_at < sqlc.narg(started_to)::timestamptz)
)
SELECT rp.id AS role_profile_id,
       rp.title,
       l.name AS seniority_level,
       count(*)::bigint AS session_count,
       max(s.started_at)::timestamptz AS last_started_at,
       max(s.score)::numeric AS best_score,
       (max(s.score) FILTER (WHERE s.position = 1))::numeric AS latest_score
FROM sessions s
JOIN public.role_profiles rp ON rp.id = s.role_profile_id
LEFT JOIN public.job_descriptions jd ON jd.id = rp.jd_id
LEFT JOIN public.levels l ON l.id = jd.level_id
GROUP BY rp.id, rp.title, l.name
ORDER BY max(s.started_at) DESC, rp.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- name: CountCandidatePracticeRoles :one
SELECT count(DISTINCT rp.id)::bigint AS roles, count(*)::bigint AS sessions
FROM public.interviews i
JOIN public.role_profiles rp ON rp.id = i.role_profile_id
WHERE rp.candidate_id = @candidate_id
  AND i.type = 'practice'
  AND (sqlc.narg(started_from)::timestamptz IS NULL OR i.started_at >= sqlc.narg(started_from)::timestamptz)
  AND (sqlc.narg(started_to)::timestamptz IS NULL OR i.started_at < sqlc.narg(started_to)::timestamptz);
