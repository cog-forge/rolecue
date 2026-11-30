-- Audit of Recruiter reads of recordings and transcripts (KAN-296). Rows are only inserted by a
-- successful read and only read by the Admin list.

-- name: InsertRecruiterAccess :exec
INSERT INTO public.recruiter_access_audit (recruiter_id, application_id, interview_id, action)
VALUES (@recruiter_id, @application_id, @interview_id, @action);

-- The ids are not foreign keys (the audit outlives the data it records), so every join is a LEFT JOIN:
-- a name or title is NULL once the account, application or posting is gone. Names only, never content.
-- name: ListRecruiterAccessAudit :many
SELECT ra.id, ra.recruiter_id, ra.application_id, ra.interview_id, ra.action, ra.created_at,
       ru.name AS recruiter_name,
       ru.email AS recruiter_email,
       cu.name AS candidate_name,
       jp.title AS job_posting_title
FROM public.recruiter_access_audit ra
LEFT JOIN public.users ru ON ru.id = ra.recruiter_id
LEFT JOIN public.applications a ON a.id = ra.application_id
LEFT JOIN public.users cu ON cu.id = a.candidate_id
LEFT JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE (sqlc.narg(recruiter_id)::uuid IS NULL OR ra.recruiter_id = sqlc.narg(recruiter_id)::uuid)
  AND (sqlc.narg(application_id)::uuid IS NULL OR ra.application_id = sqlc.narg(application_id)::uuid)
ORDER BY ra.created_at DESC, ra.id DESC
LIMIT @page_size OFFSET @page_offset;

-- name: CountRecruiterAccessAudit :one
SELECT count(*)::bigint AS total
FROM public.recruiter_access_audit
WHERE (sqlc.narg(recruiter_id)::uuid IS NULL OR recruiter_id = sqlc.narg(recruiter_id)::uuid)
  AND (sqlc.narg(application_id)::uuid IS NULL OR application_id = sqlc.narg(application_id)::uuid);
