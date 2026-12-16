-- Recruiter knowledge documents behind reverse questions (KAN-416).

-- name: CountDocuments :one
SELECT count(*)::int FROM public.recruiter_documents WHERE recruiter_id = $1 AND deleted_at IS NULL;

-- name: CreateDocument :one
INSERT INTO public.recruiter_documents (recruiter_id, title, file_name, mime_type, size_bytes, object_key, replaces_id)
VALUES (@recruiter_id, @title, @file_name, @mime_type, @size_bytes, @object_key, sqlc.narg('replaces_id'))
RETURNING id, recruiter_id, title, file_name, mime_type, size_bytes, object_key, status, failure_reason, replaces_id,
    created_at, updated_at;

-- name: ListDocuments :many
SELECT d.id, d.recruiter_id, d.title, d.file_name, d.mime_type, d.size_bytes, d.object_key, d.status, d.failure_reason,
    d.replaces_id, d.created_at, d.updated_at,
    (SELECT count(*) FROM public.recruiter_document_passages p WHERE p.document_id = d.id)::int AS passage_count,
    (SELECT count(*) FROM public.job_posting_documents l WHERE l.document_id = d.id)::int AS posting_count
FROM public.recruiter_documents d
WHERE d.recruiter_id = $1 AND d.deleted_at IS NULL
ORDER BY d.created_at DESC, d.id;

-- name: GetDocument :one
SELECT d.id, d.recruiter_id, d.title, d.file_name, d.mime_type, d.size_bytes, d.object_key, d.status, d.failure_reason,
    d.replaces_id, d.created_at, d.updated_at,
    (SELECT count(*) FROM public.recruiter_document_passages p WHERE p.document_id = d.id)::int AS passage_count,
    (SELECT count(*) FROM public.job_posting_documents l WHERE l.document_id = d.id)::int AS posting_count
FROM public.recruiter_documents d
WHERE d.id = @id AND d.recruiter_id = @recruiter_id AND d.deleted_at IS NULL;

-- name: ListPassages :many
SELECT id, ordinal, section_title, content
FROM public.recruiter_document_passages
WHERE document_id = $1
ORDER BY ordinal;

-- name: ActivateDocument :one
UPDATE public.recruiter_documents
SET status = 'active', updated_at = statement_timestamp()
WHERE id = @id AND recruiter_id = @recruiter_id AND deleted_at IS NULL AND status = 'review'
RETURNING replaces_id;

-- name: CopyLinks :exec
INSERT INTO public.job_posting_documents (job_posting_id, document_id)
SELECT job_posting_id, @new_id::uuid FROM public.job_posting_documents WHERE document_id = @old_id::uuid
ON CONFLICT DO NOTHING;

-- name: RetireDocument :one
UPDATE public.recruiter_documents
SET deleted_at = statement_timestamp(), updated_at = statement_timestamp()
WHERE id = @id AND recruiter_id = @recruiter_id AND deleted_at IS NULL
RETURNING object_key;

-- name: DeleteDocumentPassages :exec
DELETE FROM public.recruiter_document_passages WHERE document_id = $1;

-- name: DeleteDocumentLinks :exec
DELETE FROM public.job_posting_documents WHERE document_id = $1;

-- name: RetryDocument :one
UPDATE public.recruiter_documents
SET status = 'processing', failure_reason = NULL, processing_started_at = NULL, updated_at = statement_timestamp()
WHERE id = @id AND recruiter_id = @recruiter_id AND deleted_at IS NULL AND status = 'failed'
    AND failure_reason = 'provider_error'
RETURNING id;

-- name: ClaimDocuments :many
UPDATE public.recruiter_documents d
SET processing_started_at = @now::timestamptz
WHERE d.id IN (
    SELECT c.id FROM public.recruiter_documents c
    WHERE c.status = 'processing' AND c.deleted_at IS NULL
        AND (c.processing_started_at IS NULL OR c.processing_started_at < @stale_before::timestamptz)
    ORDER BY c.created_at
    LIMIT @batch
    FOR UPDATE SKIP LOCKED
)
RETURNING d.id, d.recruiter_id, d.title, d.mime_type, d.object_key;

-- name: LockProcessingDocument :one
SELECT id FROM public.recruiter_documents
WHERE id = $1 AND status = 'processing' AND deleted_at IS NULL
FOR UPDATE;

-- name: InsertPassage :exec
INSERT INTO public.recruiter_document_passages (document_id, ordinal, section_title, content, embedding, embedding_model)
VALUES (@document_id, @ordinal, @section_title, @content, @embedding, @embedding_model);

-- name: FinishProcessing :exec
UPDATE public.recruiter_documents
SET status = 'review', processing_started_at = NULL, updated_at = statement_timestamp()
WHERE id = $1;

-- name: FailProcessing :exec
UPDATE public.recruiter_documents
SET status = 'failed', failure_reason = @reason, processing_started_at = NULL, updated_at = statement_timestamp()
WHERE id = @id AND status = 'processing' AND deleted_at IS NULL;

-- name: PostingOwned :one
SELECT EXISTS (SELECT 1 FROM public.job_postings WHERE id = @posting_id AND recruiter_id = @recruiter_id);

-- name: CountOwnActiveDocuments :one
SELECT count(*)::int FROM public.recruiter_documents
WHERE recruiter_id = @recruiter_id AND status = 'active' AND deleted_at IS NULL AND id = ANY(@ids::uuid[]);

-- name: DeletePostingLinks :exec
DELETE FROM public.job_posting_documents WHERE job_posting_id = $1;

-- name: InsertPostingLink :exec
INSERT INTO public.job_posting_documents (job_posting_id, document_id) VALUES (@posting_id, @document_id)
ON CONFLICT DO NOTHING;

-- name: ListPostingDocuments :many
SELECT d.id, d.recruiter_id, d.title, d.file_name, d.mime_type, d.size_bytes, d.object_key, d.status, d.failure_reason,
    d.replaces_id, d.created_at, d.updated_at,
    (SELECT count(*) FROM public.recruiter_document_passages p WHERE p.document_id = d.id)::int AS passage_count,
    (SELECT count(*) FROM public.job_posting_documents x WHERE x.document_id = d.id)::int AS posting_count
FROM public.job_posting_documents l
JOIN public.recruiter_documents d ON d.id = l.document_id
WHERE l.job_posting_id = @posting_id AND d.recruiter_id = @recruiter_id AND d.deleted_at IS NULL
ORDER BY d.title, d.id;

-- name: HasPostingDocuments :one
SELECT EXISTS (
    SELECT 1
    FROM public.job_posting_documents l
    JOIN public.job_postings jp ON jp.id = l.job_posting_id
    JOIN public.recruiter_documents d ON d.id = l.document_id AND d.recruiter_id = jp.recruiter_id
    WHERE l.job_posting_id = $1 AND d.status = 'active' AND d.deleted_at IS NULL
);

-- name: SearchVector :many
SELECT p.id, p.document_id, d.title, p.section_title, p.content, (1 - (p.embedding <=> @query))::float8 AS similarity
FROM public.job_posting_documents l
JOIN public.job_postings jp ON jp.id = l.job_posting_id
JOIN public.recruiter_documents d ON d.id = l.document_id AND d.recruiter_id = jp.recruiter_id
JOIN public.recruiter_document_passages p ON p.document_id = d.id
WHERE l.job_posting_id = @posting_id AND d.status = 'active' AND d.deleted_at IS NULL
ORDER BY p.embedding <=> @query, p.id
LIMIT @depth;

-- name: SearchText :many
-- Any word of the question matches (OR), ranked by how much of it a passage covers: an AND of every word of a
-- natural question ("How many PTO days do I get?") almost never matches a passage.
WITH q AS (
    SELECT to_tsquery('english', replace(plainto_tsquery('english', @question)::text, ' & ', ' | ')) AS query
)
SELECT p.id, p.document_id, d.title, p.section_title, p.content
FROM q, public.job_posting_documents l
JOIN public.job_postings jp ON jp.id = l.job_posting_id
JOIN public.recruiter_documents d ON d.id = l.document_id AND d.recruiter_id = jp.recruiter_id
JOIN public.recruiter_document_passages p ON p.document_id = d.id
WHERE l.job_posting_id = @posting_id AND d.status = 'active' AND d.deleted_at IS NULL
    AND p.search_tsv @@ q.query
ORDER BY ts_rank_cd(p.search_tsv, q.query) DESC, p.id
LIMIT @depth;

-- name: ApplicationOwned :one
SELECT EXISTS (
    SELECT 1 FROM public.applications a JOIN public.job_postings jp ON jp.id = a.job_posting_id
    WHERE a.id = @application_id AND jp.id = @posting_id AND jp.recruiter_id = @recruiter_id
);

-- name: ListCandidateQuestions :many
SELECT e.seq, e.question, e.reply, e.reply_source, e.fixed_reason, e.citations
FROM public.interviews i
JOIN public.interview_reverse_exchanges e ON e.interview_id = i.id
WHERE i.application_id = $1
ORDER BY e.seq;

-- name: CitedDocumentTitles :many
SELECT DISTINCT d.title
FROM public.recruiter_document_passages p
JOIN public.recruiter_documents d ON d.id = p.document_id
WHERE p.id = ANY(@passage_ids::uuid[])
ORDER BY d.title;

-- A Recruiter reading the Candidate's reverse questions and the replies is audited like reading the
-- transcript (KAN-296): they are the Candidate's own words from the interview. Same table and action as the
-- transcript read. It writes a row only when the interview has an exchange to read.
-- name: InsertCandidateQuestionsAccess :exec
INSERT INTO public.recruiter_access_audit (recruiter_id, application_id, interview_id, action)
SELECT DISTINCT @recruiter_id::uuid, i.application_id, i.id, 'transcript_view'
FROM public.interviews i
JOIN public.interview_reverse_exchanges e ON e.interview_id = i.id
WHERE i.application_id = @application_id;
