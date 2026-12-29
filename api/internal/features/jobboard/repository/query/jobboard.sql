-- The job board is the Candidate's read-only view of Job Postings. Only status 'open' (approved by
-- an Admin and still accepting Applications) is discoverable, and only once its Recruiter has funded
-- interview slots (interview_slot IS NOT NULL): funding is what opens intake to Candidates. An
-- approved posting that is not funded yet is not found, like every other status.
-- A posting whose Recruiter is currently locked is hidden too (is_locked with no expiry or an
-- expiry still ahead). Nothing is written: once the lock is lifted or expires the posting shows
-- again, and its status, Applications and refunds are untouched. Every query repeats the predicate.
-- Queries never select the question bank, evaluation weights, capacity, the reject reason or the
-- required avatar/voice.

-- Every filter is optional: a NULL argument disables it. search and location are LIKE patterns the
-- service has already escaped; employment_type matches the whole value, ignoring case.
-- Amounts are never converted, so the service refuses min_salary and the salary_desc order without a
-- salary_currency: only amounts of one currency are compared.
-- top_skills is a preview for the card: the first five required requirements in the same order the
-- detail lists them; required_skill_count lets the card say how many more there are.
-- name: ListOpenPostings :many
SELECT jp.id, jp.title, u.company_name, jp.location, jp.employment_type, jp.salary_min, jp.salary_max,
       jp.salary_currency, lower(l.name) AS level_name, jp.created_at, jp.published_at,
       ARRAY(
           SELECT r.name FROM public.requirements r
           WHERE r.jd_id = jp.jd_id AND r.type = 'required'
           ORDER BY r.name, r.id LIMIT 5
       )::text[] AS top_skills,
       (SELECT count(*) FROM public.requirements r WHERE r.jd_id = jp.jd_id AND r.type = 'required') AS required_skill_count
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
JOIN public.levels l ON l.id = jd.level_id
WHERE jp.status = 'open' AND jp.interview_slot IS NOT NULL
  AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))
  AND (sqlc.narg(published_from)::timestamptz IS NULL OR jp.published_at >= sqlc.narg(published_from)::timestamptz)
  AND (sqlc.narg(published_to)::timestamptz IS NULL OR jp.published_at < sqlc.narg(published_to)::timestamptz)
  AND (sqlc.narg(search)::text IS NULL
       OR jp.title ILIKE '%' || sqlc.narg(search)::text || '%'
       OR COALESCE(u.company_name, '') ILIKE '%' || sqlc.narg(search)::text || '%'
       OR EXISTS (SELECT 1 FROM public.requirements r WHERE r.jd_id = jp.jd_id AND r.name ILIKE '%' || sqlc.narg(search)::text || '%'))
  AND (sqlc.narg(location)::text IS NULL OR jp.location ILIKE '%' || sqlc.narg(location)::text || '%')
  AND (sqlc.narg(employment_type)::text IS NULL OR lower(jp.employment_type) = lower(sqlc.narg(employment_type)::text))
  AND (sqlc.narg(seniority_level)::text IS NULL OR lower(l.name) = lower(sqlc.narg(seniority_level)::text))
  AND (sqlc.narg(salary_currency)::text IS NULL OR jp.salary_currency = sqlc.narg(salary_currency)::text)
  AND (sqlc.narg(min_salary)::int IS NULL OR COALESCE(jp.salary_max, jp.salary_min) >= sqlc.narg(min_salary)::int)
ORDER BY
  CASE WHEN @sort::text = 'salary_desc' THEN COALESCE(jp.salary_max, jp.salary_min) END DESC NULLS LAST,
  jp.published_at DESC NULLS LAST, jp.created_at DESC, jp.id DESC
LIMIT @page_limit OFFSET @page_offset;

-- Joins the same tables as the list, so a posting the list cannot show is not counted either.
-- name: CountOpenPostings :one
SELECT count(*)
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
JOIN public.levels l ON l.id = jd.level_id
WHERE jp.status = 'open' AND jp.interview_slot IS NOT NULL
  AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()))
  AND (sqlc.narg(published_from)::timestamptz IS NULL OR jp.published_at >= sqlc.narg(published_from)::timestamptz)
  AND (sqlc.narg(published_to)::timestamptz IS NULL OR jp.published_at < sqlc.narg(published_to)::timestamptz)
  AND (sqlc.narg(search)::text IS NULL
       OR jp.title ILIKE '%' || sqlc.narg(search)::text || '%'
       OR COALESCE(u.company_name, '') ILIKE '%' || sqlc.narg(search)::text || '%'
       OR EXISTS (SELECT 1 FROM public.requirements r WHERE r.jd_id = jp.jd_id AND r.name ILIKE '%' || sqlc.narg(search)::text || '%'))
  AND (sqlc.narg(location)::text IS NULL OR jp.location ILIKE '%' || sqlc.narg(location)::text || '%')
  AND (sqlc.narg(employment_type)::text IS NULL OR lower(jp.employment_type) = lower(sqlc.narg(employment_type)::text))
  AND (sqlc.narg(seniority_level)::text IS NULL OR lower(l.name) = lower(sqlc.narg(seniority_level)::text))
  AND (sqlc.narg(salary_currency)::text IS NULL OR jp.salary_currency = sqlc.narg(salary_currency)::text)
  AND (sqlc.narg(min_salary)::int IS NULL OR COALESCE(jp.salary_max, jp.salary_min) >= sqlc.narg(min_salary)::int);

-- name: GetOpenPosting :one
SELECT jp.id, jp.jd_id, jp.title, u.company_name, u.company_website, COALESCE(btrim(u.name), '')::text AS recruiter_name, jp.location, jp.employment_type,
       jp.salary_min, jp.salary_max, jp.salary_currency, jp.interview_duration, jp.interview_window_hours, lower(l.name) AS level_name, jp.created_at, jp.published_at,
       jd.content_path, jd.raw_text, own.id AS application_id
FROM public.job_postings jp
JOIN public.users u ON u.id = jp.recruiter_id
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
JOIN public.levels l ON l.id = jd.level_id
-- The Candidate's own Application to this posting, if any (apply allows one per posting): it gives
-- already_applied and the link to the Application.
LEFT JOIN public.applications own ON own.job_posting_id = jp.id AND own.candidate_id = @candidate_id
WHERE jp.id = @id AND jp.status = 'open' AND jp.interview_slot IS NOT NULL
  AND NOT (u.is_locked IS TRUE AND (u.lock_expires_at IS NULL OR u.lock_expires_at > now()));

-- name: ListPostingRequirements :many
SELECT name, target, type::text AS type
FROM public.requirements
WHERE jd_id = @jd_id
ORDER BY name, id;
