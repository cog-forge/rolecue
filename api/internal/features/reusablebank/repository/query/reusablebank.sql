-- Private reusable Question Bank queries (WS-1A).
-- Global Deadlock-Free Lock Hierarchy:
--   1. job_postings -> 2. pg_advisory_xact_lock(owner) -> 3. rubrics (ORDER BY id FOR SHARE)
--   -> 4. reusable_questions (ORDER BY id FOR UPDATE / FOR NO KEY UPDATE) -> 5. core_questions

-- name: LockOwnerBank :exec
SELECT pg_advisory_xact_lock(hashtextextended(@lock_key::text, 0));

-- name: LockUsableRubrics :many
SELECT r.id
FROM public.rubrics r
WHERE r.id = ANY(@rubric_ids::uuid[])
  AND r.is_active
  AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid)
ORDER BY r.id
FOR SHARE;

-- name: LevelExists :one
-- A level is a system level (no owner) or one of the caller's own custom levels.
SELECT EXISTS (SELECT 1 FROM public.levels WHERE id = @id::uuid AND (owner_id IS NULL OR owner_id = @owner_id::uuid))::boolean;

-- name: CountActiveByOwner :one
SELECT count(*)::bigint
FROM public.reusable_questions
WHERE owner_id = @owner_id::uuid AND is_active = true;

-- name: GetOwnerQuestionBankLimit :one
SELECT public.resolve_entitlement_int(@owner_id::uuid, 'qbank.max_active_questions', @default_limit::int)::int;

-- name: GetOwnerSummary :one
SELECT
    count(*) FILTER (WHERE rq.is_active)::bigint AS active_count,
    count(*) FILTER (WHERE NOT rq.is_active)::bigint AS archived_count,
    count(*) FILTER (
        WHERE rq.is_active AND (
            NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))
            OR NOT (
                rq.expected_answer IS NOT NULL
                AND rq.expected_answer ~ '\S'
                AND char_length(rq.expected_answer) <= @max_answer_runes::int
                AND cardinality(regexp_split_to_array(btrim(rq.expected_answer, E' \t\n\r\f\v'), '\s+')) <= @max_answer_words::int
            )
        )
    )::bigint AS needs_attention_count
FROM public.reusable_questions rq
LEFT JOIN public.rubrics r ON r.id = rq.rubric_id
WHERE rq.owner_id = @owner_id::uuid;

-- name: ListOwnerTags :many
SELECT DISTINCT tag::text AS tag
FROM public.reusable_questions rq, unnest(rq.tags) AS tag
WHERE rq.owner_id = @owner_id::uuid
  AND rq.is_active = true
ORDER BY tag ASC;

-- name: ListTopicsForOwner :many
SELECT
    qt.id,
    qt.parent_id,
    qt.depth,
    qt.slug,
    qt.name,
    qt.path,
    (qt.owner_id IS NOT NULL)::boolean AS is_custom,
    (
        SELECT count(*)::bigint
        FROM public.reusable_questions rq
        JOIN public.question_topics qtc ON qtc.id = rq.topic_id
        WHERE rq.owner_id = @owner_id::uuid
          AND rq.is_active = true
          AND (qtc.path = qt.path OR qtc.path LIKE qt.path || '/%')
    ) AS question_count
FROM public.question_topics qt
WHERE qt.owner_id IS NULL OR qt.owner_id = @owner_id::uuid
ORDER BY qt.depth ASC, qt.path ASC;

-- name: GetTopicForOwner :one
SELECT id, parent_id, depth, slug, name, path, (owner_id IS NOT NULL)::boolean AS is_custom
FROM public.question_topics
WHERE id = @id::uuid AND (owner_id IS NULL OR owner_id = @owner_id::uuid);

-- name: TopicPathExistsForOwner :one
SELECT EXISTS (
    SELECT 1
    FROM public.question_topics
    WHERE path = @path::text
      AND (owner_id IS NULL OR owner_id = @owner_id::uuid)
)::boolean AS exists;

-- name: InsertCustomSubtopic :one
INSERT INTO public.question_topics (parent_id, owner_id, depth, slug, name, path)
VALUES (sqlc.narg('parent_id')::uuid, @owner_id::uuid, @depth::smallint, @slug::text, @name::text, @path::text)
RETURNING id, parent_id, depth, slug, name, path, (owner_id IS NOT NULL)::boolean AS is_custom;

-- Admin System Taxonomy Management (owner_id IS NULL).
-- name: ListSystemTopics :many
SELECT
    qt.id,
    qt.parent_id,
    qt.depth,
    qt.slug,
    qt.name,
    qt.path,
    (
        SELECT count(*)::bigint
        FROM public.reusable_questions rq
        JOIN public.question_topics qtc ON qtc.id = rq.topic_id
        WHERE rq.is_active = true
          AND (qtc.path = qt.path OR qtc.path LIKE qt.path || '/%')
    ) AS question_count
FROM public.question_topics qt
WHERE qt.owner_id IS NULL
ORDER BY qt.depth ASC, qt.path ASC;

-- name: GetSystemTopic :one
SELECT id, parent_id, depth, slug, name, path
FROM public.question_topics
WHERE id = @id::uuid AND owner_id IS NULL;

-- name: InsertSystemTopic :one
INSERT INTO public.question_topics (parent_id, owner_id, depth, slug, name, path)
VALUES (sqlc.narg('parent_id')::uuid, NULL, @depth::smallint, @slug::text, @name::text, @path::text)
RETURNING id, parent_id, depth, slug, name, path;

-- name: UpdateSystemTopic :one
UPDATE public.question_topics
SET name = @name::text,
    slug = @slug::text,
    path = @path::text
WHERE id = @id::uuid AND owner_id IS NULL
RETURNING id, parent_id, depth, slug, name, path;

-- name: UpdateSystemTopicChildPaths :exec
UPDATE public.question_topics
SET path = @new_prefix::text || substring(path FROM char_length(@old_prefix::text) + 1)
WHERE owner_id IS NULL AND path LIKE @old_prefix::text || '/%';

-- name: DeleteSystemTopicSubtree :execrows
DELETE FROM public.question_topics
WHERE owner_id IS NULL
  AND (id = @id::uuid OR path LIKE @path_prefix::text || '/%');

-- name: ListActiveBankForSemanticCheck :many
SELECT
    rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.question_type, rq.updated_at,
    rq.topic_id, qt.name AS topic_name, qt.path AS topic_path
FROM public.reusable_questions rq
LEFT JOIN public.question_topics qt ON qt.id = rq.topic_id AND (qt.owner_id IS NULL OR qt.owner_id = @owner_id::uuid)
WHERE rq.owner_id = @owner_id::uuid
  AND rq.is_active = true
ORDER BY rq.updated_at DESC, rq.id DESC
LIMIT @candidate_limit::int;

-- name: GetActiveByNormalizedHash :one
SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at
FROM public.reusable_questions rq
WHERE rq.owner_id = @owner_id::uuid
  AND rq.is_active = true
  AND rq.normalized_hash = @normalized_hash::text
  AND (sqlc.narg('exclude_id')::uuid IS NULL OR rq.id <> sqlc.narg('exclude_id')::uuid);

-- Ranked GIN pre-filter: returns top 25 active questions by shared token count so common terms never crowd out true matches.
-- name: FindNearDuplicateCandidates :many
SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at, rq.search_tokens
FROM public.reusable_questions rq
WHERE rq.owner_id = @owner_id::uuid
  AND rq.is_active = true
  AND rq.search_tokens && @tokens::text[]
ORDER BY (
    SELECT count(*)
    FROM unnest(rq.search_tokens) AS t
    WHERE t = ANY(@tokens::text[])
) DESC, rq.updated_at DESC, rq.id DESC
LIMIT @candidate_limit::int;

-- Batched exact check: one round trip for the whole save batch (served by the partial unique hash index).
-- name: FindActiveByHashes :many
SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at, rq.normalized_hash
FROM public.reusable_questions rq
WHERE rq.owner_id = @owner_id::uuid
  AND rq.is_active = true
  AND rq.normalized_hash = ANY(@hashes::text[]);

-- Batched lexical candidates: @items is a JSON array of token arrays; each item gets its own top-N
-- by shared tokens, in a single round trip instead of one query per item.
-- name: FindNearDuplicateCandidatesBatch :many
WITH items AS (
    SELECT (t.ord - 1)::int AS idx,
           ARRAY(SELECT jsonb_array_elements_text(t.e))::text[] AS tokens
    FROM jsonb_array_elements(@items::jsonb) WITH ORDINALITY AS t(e, ord)
)
SELECT i.idx, c.id, c.content, c.rubric_id, c.expected_answer, c.tags, c.level_id, c.difficulty, c.updated_at, c.search_tokens
FROM items i
CROSS JOIN LATERAL (
    SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at, rq.search_tokens
    FROM public.reusable_questions rq
    WHERE rq.owner_id = @owner_id::uuid
      AND rq.is_active = true
      AND rq.search_tokens && i.tokens
    ORDER BY (
        SELECT count(*) FROM unnest(rq.search_tokens) AS u WHERE u = ANY(i.tokens)
    ) DESC, rq.updated_at DESC, rq.id DESC
    LIMIT @candidate_limit::int
) c;

-- name: GetReusableQuestionByID :one
SELECT
    rq.id, rq.source_type, rq.content, rq.tags, rq.topic_id, qt.name AS topic_name, qt.path AS topic_path,
    rq.level_id, l.name AS level_name,
    rq.difficulty, rq.question_type, rq.rubric_id, r.name AS rubric_name, rq.expected_answer,
    rq.is_active, rq.import_count, rq.last_imported_at, rq.created_at, rq.updated_at,
    (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))::boolean AS rubric_usable
FROM public.reusable_questions rq
LEFT JOIN public.question_topics qt ON qt.id = rq.topic_id AND (qt.owner_id IS NULL OR qt.owner_id = @owner_id::uuid)
LEFT JOIN public.levels l ON l.id = rq.level_id
LEFT JOIN public.rubrics r ON r.id = rq.rubric_id
WHERE rq.id = @id::uuid AND rq.owner_id = @owner_id::uuid;

-- name: CountReusableQuestions :one
SELECT count(*)::bigint
FROM public.reusable_questions rq
LEFT JOIN public.question_topics qt ON qt.id = rq.topic_id AND (qt.owner_id IS NULL OR qt.owner_id = @owner_id::uuid)
LEFT JOIN public.rubrics r ON r.id = rq.rubric_id
WHERE rq.owner_id = @owner_id::uuid
  AND (
      (@status::text = 'active' AND rq.is_active = true)
      OR (@status::text = 'archived' AND rq.is_active = false)
      OR (@status::text = 'needs_attention' AND rq.is_active = true AND (
          NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))
          OR NOT (
              rq.expected_answer IS NOT NULL
              AND rq.expected_answer ~ '\S'
              AND char_length(rq.expected_answer) <= @max_answer_runes::int
              AND cardinality(regexp_split_to_array(btrim(rq.expected_answer, E' \t\n\r\f\v'), '\s+')) <= @max_answer_words::int
          )
      ))
  )
  AND (
      NOT @ready_only::boolean
      OR (
          rq.is_active = true
          AND r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid)
          AND rq.expected_answer IS NOT NULL
          AND rq.expected_answer ~ '\S'
          AND char_length(rq.expected_answer) <= @max_answer_runes::int
          AND cardinality(regexp_split_to_array(btrim(rq.expected_answer, E' \t\n\r\f\v'), '\s+')) <= @max_answer_words::int
      )
  )
  AND (sqlc.narg('search_pattern')::text IS NULL OR rq.content ILIKE sqlc.narg('search_pattern')::text ESCAPE '\')
  AND (cardinality(@tags::text[]) = 0 OR rq.tags @> @tags::text[])
  AND (sqlc.narg('topic_path')::text IS NULL OR (qt.path IS NOT NULL AND (qt.path = sqlc.narg('topic_path')::text OR qt.path LIKE sqlc.narg('topic_path')::text || '/%')))
  AND (sqlc.narg('level_id')::uuid IS NULL OR rq.level_id = sqlc.narg('level_id')::uuid)
  AND (sqlc.narg('difficulty')::text IS NULL OR rq.difficulty = sqlc.narg('difficulty')::text)
  AND (sqlc.narg('question_type')::text IS NULL OR rq.question_type = sqlc.narg('question_type')::text)
  AND (sqlc.narg('rubric_id')::uuid IS NULL OR rq.rubric_id = sqlc.narg('rubric_id')::uuid)
  AND (
      cardinality(@metric_ids::uuid[]) = 0
      OR EXISTS (
          SELECT 1
          FROM public.rubrics mr
          JOIN public.rubric_criteria rc ON rc.rubric_id = mr.id
          WHERE mr.id = rq.rubric_id
            AND mr.is_active = true
            AND (mr.scope = 'system' OR mr.owner_id = @owner_id::uuid)
            AND rc.metric_id = ANY(@metric_ids::uuid[])
      )
  );

-- name: ListReusableQuestions :many
SELECT
    rq.id, rq.source_type, rq.content, rq.tags, rq.topic_id, qt.name AS topic_name, qt.path AS topic_path,
    rq.level_id, l.name AS level_name,
    rq.difficulty, rq.question_type, rq.rubric_id, r.name AS rubric_name, rq.expected_answer,
    rq.is_active, rq.import_count, rq.last_imported_at, rq.created_at, rq.updated_at,
    (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))::boolean AS rubric_usable
FROM public.reusable_questions rq
LEFT JOIN public.question_topics qt ON qt.id = rq.topic_id AND (qt.owner_id IS NULL OR qt.owner_id = @owner_id::uuid)
LEFT JOIN public.levels l ON l.id = rq.level_id
LEFT JOIN public.rubrics r ON r.id = rq.rubric_id
WHERE rq.owner_id = @owner_id::uuid
  AND (
      (@status::text = 'active' AND rq.is_active = true)
      OR (@status::text = 'archived' AND rq.is_active = false)
      OR (@status::text = 'needs_attention' AND rq.is_active = true AND (
          NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))
          OR NOT (
              rq.expected_answer IS NOT NULL
              AND rq.expected_answer ~ '\S'
              AND char_length(rq.expected_answer) <= @max_answer_runes::int
              AND cardinality(regexp_split_to_array(btrim(rq.expected_answer, E' \t\n\r\f\v'), '\s+')) <= @max_answer_words::int
          )
      ))
  )
  AND (
      NOT @ready_only::boolean
      OR (
          rq.is_active = true
          AND r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid)
          AND rq.expected_answer IS NOT NULL
          AND rq.expected_answer ~ '\S'
          AND char_length(rq.expected_answer) <= @max_answer_runes::int
          AND cardinality(regexp_split_to_array(btrim(rq.expected_answer, E' \t\n\r\f\v'), '\s+')) <= @max_answer_words::int
      )
  )
  AND (sqlc.narg('search_pattern')::text IS NULL OR rq.content ILIKE sqlc.narg('search_pattern')::text ESCAPE '\')
  AND (cardinality(@tags::text[]) = 0 OR rq.tags @> @tags::text[])
  AND (sqlc.narg('topic_path')::text IS NULL OR (qt.path IS NOT NULL AND (qt.path = sqlc.narg('topic_path')::text OR qt.path LIKE sqlc.narg('topic_path')::text || '/%')))
  AND (sqlc.narg('level_id')::uuid IS NULL OR rq.level_id = sqlc.narg('level_id')::uuid)
  AND (sqlc.narg('difficulty')::text IS NULL OR rq.difficulty = sqlc.narg('difficulty')::text)
  AND (sqlc.narg('question_type')::text IS NULL OR rq.question_type = sqlc.narg('question_type')::text)
  AND (sqlc.narg('rubric_id')::uuid IS NULL OR rq.rubric_id = sqlc.narg('rubric_id')::uuid)
  AND (
      cardinality(@metric_ids::uuid[]) = 0
      OR EXISTS (
          SELECT 1
          FROM public.rubrics mr
          JOIN public.rubric_criteria rc ON rc.rubric_id = mr.id
          WHERE mr.id = rq.rubric_id
            AND mr.is_active = true
            AND (mr.scope = 'system' OR mr.owner_id = @owner_id::uuid)
            AND rc.metric_id = ANY(@metric_ids::uuid[])
      )
  )
ORDER BY
    CASE WHEN @sort_by::text = 'most_used' THEN rq.import_count END DESC,
    CASE WHEN @sort_by::text = 'most_used' THEN rq.last_imported_at END DESC NULLS LAST,
    CASE WHEN @sort_by::text = 'created_desc' THEN rq.created_at END DESC,
    CASE WHEN @sort_by::text = 'updated_desc' THEN rq.updated_at END DESC,
    rq.id DESC
LIMIT @page_limit::int OFFSET @page_offset::int;

-- name: InsertReusableQuestion :one
INSERT INTO public.reusable_questions (
    owner_id, source_type, content, normalized_hash, search_tokens,
    tags, topic_id, level_id, difficulty, question_type, rubric_id, expected_answer
) VALUES (
    @owner_id::uuid, @source_type::text, @content::text, @normalized_hash::text, @search_tokens::text[],
    @tags::text[], sqlc.narg('topic_id')::uuid, sqlc.narg('level_id')::uuid, sqlc.narg('difficulty')::text,
    sqlc.narg('question_type')::text, sqlc.narg('rubric_id')::uuid, sqlc.narg('expected_answer')::text
)
RETURNING id;

-- name: LockReusableQuestionForUpdate :one
SELECT id, owner_id, source_type, content, normalized_hash, search_tokens,
       tags, topic_id, level_id, difficulty, question_type, rubric_id, expected_answer,
       is_active, import_count, last_imported_at, created_at, updated_at
FROM public.reusable_questions
WHERE id = @id::uuid AND owner_id = @owner_id::uuid
FOR UPDATE;

-- name: LockReusableQuestionsByIDsForUpdate :many
SELECT id, owner_id, source_type, content, normalized_hash, search_tokens,
       tags, topic_id, level_id, difficulty, question_type, rubric_id, expected_answer,
       is_active, import_count, last_imported_at, created_at, updated_at
FROM public.reusable_questions
WHERE owner_id = @owner_id::uuid AND id = ANY(@ids::uuid[])
ORDER BY id
FOR UPDATE;

-- name: UpdateReusableQuestion :exec
UPDATE public.reusable_questions
SET content = @content::text,
    normalized_hash = @normalized_hash::text,
    search_tokens = @search_tokens::text[],
    tags = @tags::text[],
    topic_id = sqlc.narg('topic_id')::uuid,
    level_id = sqlc.narg('level_id')::uuid,
    difficulty = sqlc.narg('difficulty')::text,
    question_type = sqlc.narg('question_type')::text,
    rubric_id = sqlc.narg('rubric_id')::uuid,
    expected_answer = sqlc.narg('expected_answer')::text,
    is_active = @is_active::boolean,
    updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
WHERE id = @id::uuid AND owner_id = @owner_id::uuid;

-- name: DeleteReusableQuestion :execrows
DELETE FROM public.reusable_questions
WHERE id = @id::uuid AND owner_id = @owner_id::uuid;

-- Authoritative posting read for Step 1 preview and Step 2 confirm (allowed from any owned posting status).
-- name: GetOwnedPostingJD :one
SELECT jp.id, jp.jd_id, jd.level_id
FROM public.job_postings jp
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
WHERE jp.id = @posting_id::uuid AND jp.recruiter_id = @owner_id::uuid;

-- name: ListPostingCoreQuestionsByIDs :many
SELECT
    cq.id, cq.content, cq.difficulty, cq.rubric_id, r.name AS rubric_name, cq.expected_answer,
    (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))::boolean AS rubric_usable
FROM public.core_questions cq
LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
WHERE cq.jd_id = @jd_id::uuid AND cq.id = ANY(@ids::uuid[]);

-- Pluggable RAG Classification Frameworks (System + Recruiter-scoped).
-- name: ListActiveFrameworksForOwner :many
SELECT
    f.id, f.owner_id, f.slug, f.name, f.description, f.source_url, f.raw_content,
    f.is_default, f.is_active, f.created_at, f.updated_at,
    (SELECT count(*)::bigint FROM public.classification_framework_chunks c WHERE c.framework_id = f.id) AS chunk_count
FROM public.classification_frameworks f
WHERE f.is_active = true
  AND (f.owner_id IS NULL OR f.owner_id = @owner_id::uuid)
ORDER BY f.is_default DESC, f.name ASC;

-- name: ListSystemFrameworks :many
SELECT
    f.id, f.owner_id, f.slug, f.name, f.description, f.source_url, f.raw_content,
    f.is_default, f.is_active, f.created_at, f.updated_at,
    (SELECT count(*)::bigint FROM public.classification_framework_chunks c WHERE c.framework_id = f.id) AS chunk_count
FROM public.classification_frameworks f
WHERE f.owner_id IS NULL
ORDER BY f.is_default DESC, f.created_at ASC;

-- name: GetFrameworkForOwner :one
SELECT
    f.id, f.owner_id, f.slug, f.name, f.description, f.source_url, f.raw_content,
    f.is_default, f.is_active, f.created_at, f.updated_at,
    (SELECT count(*)::bigint FROM public.classification_framework_chunks c WHERE c.framework_id = f.id) AS chunk_count
FROM public.classification_frameworks f
WHERE f.id = @id::uuid
  AND f.is_active = true
  AND (f.owner_id IS NULL OR f.owner_id = @owner_id::uuid);

-- name: GetDefaultSystemFramework :one
SELECT
    f.id, f.owner_id, f.slug, f.name, f.description, f.source_url, f.raw_content,
    f.is_default, f.is_active, f.created_at, f.updated_at,
    (SELECT count(*)::bigint FROM public.classification_framework_chunks c WHERE c.framework_id = f.id) AS chunk_count
FROM public.classification_frameworks f
WHERE f.owner_id IS NULL AND f.is_active = true
ORDER BY f.is_default DESC, f.created_at ASC
LIMIT 1;

-- name: GetSystemFrameworkByID :one
SELECT
    f.id, f.owner_id, f.slug, f.name, f.description, f.source_url, f.raw_content,
    f.is_default, f.is_active, f.created_at, f.updated_at,
    (SELECT count(*)::bigint FROM public.classification_framework_chunks c WHERE c.framework_id = f.id) AS chunk_count
FROM public.classification_frameworks f
WHERE f.id = @id::uuid AND f.owner_id IS NULL;

-- name: ListFrameworkChunks :many
SELECT id, framework_id, chunk_index, section_title, content, difficulty_hint, keywords
FROM public.classification_framework_chunks
WHERE framework_id = @framework_id::uuid
ORDER BY chunk_index ASC;

-- RAG Retrieval: always include core mapping chunks (difficulty_hint IS NULL) plus top-K FTS ranked chunks.
-- name: RetrieveFrameworkChunks :many
SELECT
    c.id, c.framework_id, c.chunk_index, c.section_title, c.content, c.difficulty_hint, c.keywords,
    (CASE WHEN c.difficulty_hint IS NULL THEN 10.0 ELSE 0.0 END
     + COALESCE(ts_rank_cd(c.search_tsv, websearch_to_tsquery('english', @query_text::text)), 0.0))::float8 AS rank_score
FROM public.classification_framework_chunks c
WHERE c.framework_id = @framework_id::uuid
ORDER BY rank_score DESC, c.chunk_index ASC
LIMIT @top_k::int;

-- name: InsertSystemFramework :one
INSERT INTO public.classification_frameworks (owner_id, slug, name, description, source_url, raw_content, is_default, is_active)
VALUES (NULL, @slug::text, @name::text, @description::text, @source_url::text, @raw_content::text, @is_default::boolean, @is_active::boolean)
RETURNING id;

-- name: UpdateSystemFramework :execrows
UPDATE public.classification_frameworks
SET slug = @slug::text,
    name = @name::text,
    description = @description::text,
    source_url = @source_url::text,
    raw_content = @raw_content::text,
    is_active = @is_active::boolean,
    updated_at = now()
WHERE id = @id::uuid AND owner_id IS NULL;

-- name: ClearSystemDefaultFrameworks :exec
UPDATE public.classification_frameworks
SET is_default = false, updated_at = now()
WHERE owner_id IS NULL AND is_default = true;

-- name: SetSystemFrameworkDefault :execrows
UPDATE public.classification_frameworks
SET is_default = true, is_active = true, updated_at = now()
WHERE id = @id::uuid AND owner_id IS NULL;

-- name: DeleteSystemFramework :execrows
DELETE FROM public.classification_frameworks
WHERE id = @id::uuid AND owner_id IS NULL;

-- name: DeleteFrameworkChunks :exec
DELETE FROM public.classification_framework_chunks
WHERE framework_id = @framework_id::uuid;

-- name: InsertFrameworkChunk :exec
INSERT INTO public.classification_framework_chunks (framework_id, chunk_index, section_title, content, difficulty_hint, keywords)
VALUES (@framework_id::uuid, @chunk_index::int, @section_title::text, @content::text, sqlc.narg('difficulty_hint')::text, @keywords::text[]);

-- Signature work queue: the next batch of questions waiting for LSH buckets. SKIP LOCKED lets two API
-- instances sign different batches. owner_id NULL = any owner (background backfill).
-- name: ClaimSignQueue :many
SELECT rq.id, rq.owner_id, rq.search_tokens
FROM public.reusable_questions rq
WHERE rq.id IN (
    SELECT q.question_id FROM public.reusable_question_sign_queue q
    WHERE (sqlc.narg('owner_id')::uuid IS NULL OR q.owner_id = sqlc.narg('owner_id')::uuid)
    LIMIT @batch_limit::int
    FOR UPDATE SKIP LOCKED
);

-- name: CountSignQueue :one
SELECT count(*)::bigint FROM public.reusable_question_sign_queue WHERE owner_id = @owner_id::uuid;

-- @item_rows is [{"id": uuid, "o": uuid, "b": [bigint x16]}]. Stores the signatures and removes them from the queue
-- in one statement. A signature is not a user edit, so updated_at and the question row are untouched.
-- name: StoreSignatures :exec
WITH rows AS (
    SELECT (e ->> 'id')::uuid AS id, (e ->> 'o')::uuid AS owner_id,
           ARRAY(SELECT jsonb_array_elements_text(e -> 'b')::bigint) AS b
    FROM jsonb_array_elements(@item_rows::jsonb) AS e
), saved AS (
    INSERT INTO public.reusable_question_signatures (question_id, owner_id, buckets)
    SELECT id, owner_id, b FROM rows
    ON CONFLICT (question_id) DO UPDATE SET buckets = EXCLUDED.buckets
    RETURNING question_id
)
DELETE FROM public.reusable_question_sign_queue WHERE question_id IN (SELECT question_id FROM saved);

-- LSH candidate lookup: every active question that shares a band bucket with an item (the owner is mixed into the
-- bucket values). @items is [[bucket x16], ...]; the result carries the item index.
-- name: FindLSHCandidatesBatch :many
WITH items AS (
    SELECT (t.ord - 1)::int AS idx,
           ARRAY(SELECT jsonb_array_elements_text(t.e)::bigint) AS b
    FROM jsonb_array_elements(@items::jsonb) WITH ORDINALITY AS t(e, ord)
)
SELECT i.idx, c.id, c.content, c.rubric_id, c.expected_answer, c.tags, c.level_id, c.difficulty, c.updated_at, c.search_tokens
FROM items i
CROSS JOIN LATERAL (
    SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at, rq.search_tokens
    FROM public.reusable_question_signatures s
    JOIN public.reusable_questions rq ON rq.id = s.question_id
    WHERE s.buckets && i.b AND rq.is_active AND rq.owner_id = @owner_id::uuid
    LIMIT @candidate_limit::int
) c;

-- Short questions (fewer than 3 tokens) only match by identical token set (Jaccard >= 0.8 forces it).
-- name: FindShortQuestionCandidatesBatch :many
WITH items AS (
    SELECT (t.ord - 1)::int AS idx,
           ARRAY(SELECT jsonb_array_elements_text(t.e))::text[] AS tokens
    FROM jsonb_array_elements(@items::jsonb) WITH ORDINALITY AS t(e, ord)
)
SELECT i.idx, c.id, c.content, c.rubric_id, c.expected_answer, c.tags, c.level_id, c.difficulty, c.updated_at, c.search_tokens
FROM items i
CROSS JOIN LATERAL (
    SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at, rq.search_tokens
    FROM public.reusable_questions rq
    WHERE rq.owner_id = @owner_id::uuid AND rq.is_active
      AND rq.search_tokens @> i.tokens AND rq.search_tokens <@ i.tokens
    LIMIT @candidate_limit::int
) c;

-- Transitional fallback for questions still waiting in the queue (same ranking as FindNearDuplicateCandidatesBatch).
-- name: FindUnsignedCandidatesBatch :many
WITH items AS (
    SELECT (t.ord - 1)::int AS idx,
           ARRAY(SELECT jsonb_array_elements_text(t.e))::text[] AS tokens
    FROM jsonb_array_elements(@items::jsonb) WITH ORDINALITY AS t(e, ord)
)
SELECT i.idx, c.id, c.content, c.rubric_id, c.expected_answer, c.tags, c.level_id, c.difficulty, c.updated_at, c.search_tokens
FROM items i
CROSS JOIN LATERAL (
    SELECT rq.id, rq.content, rq.rubric_id, rq.expected_answer, rq.tags, rq.level_id, rq.difficulty, rq.updated_at, rq.search_tokens
    FROM public.reusable_question_sign_queue q
    JOIN public.reusable_questions rq ON rq.id = q.question_id
    WHERE q.owner_id = @owner_id::uuid AND rq.is_active AND rq.search_tokens && i.tokens
    ORDER BY (SELECT count(*) FROM unnest(rq.search_tokens) AS u WHERE u = ANY (i.tokens)) DESC, rq.updated_at DESC, rq.id DESC
    LIMIT @candidate_limit::int
) c;

-- Personal suggestions: for each item, the owner's most similar questions that already have a topic. The
-- recruiter's own classification choices are the examples a suggestion is built from.
-- name: FindSimilarClassifiedBatch :many
WITH items AS (
    SELECT (t.ord - 1)::int AS idx,
           ARRAY(SELECT jsonb_array_elements_text(t.e))::text[] AS tokens
    FROM jsonb_array_elements(@items::jsonb) WITH ORDINALITY AS t(e, ord)
)
SELECT i.idx, c.id, c.content, c.topic_id, c.topic_name, c.topic_path, c.question_type, c.difficulty, c.tags, c.search_tokens
FROM items i
CROSS JOIN LATERAL (
    SELECT rq.id, rq.content, rq.topic_id, qt.name AS topic_name, qt.path AS topic_path,
           rq.question_type, rq.difficulty, rq.tags, rq.search_tokens
    FROM public.reusable_questions rq
    JOIN public.question_topics qt ON qt.id = rq.topic_id
    WHERE rq.owner_id = @owner_id::uuid
      AND rq.is_active = true
      AND rq.search_tokens && i.tokens
    ORDER BY (
        SELECT count(*) FROM unnest(rq.search_tokens) AS u WHERE u = ANY(i.tokens)
    ) DESC, rq.updated_at DESC, rq.id DESC
    LIMIT @neighbour_limit::int
) c;

-- name: RenameCustomTopic :one
UPDATE public.question_topics SET name = @name::text
WHERE id = @id::uuid AND owner_id = @owner_id::uuid
RETURNING id, parent_id, depth, slug, name, path, true::boolean AS is_custom;

-- name: CountCustomTopicUse :one
SELECT
    (SELECT count(*) FROM public.question_topics c WHERE c.parent_id = @id::uuid)::bigint AS children,
    (SELECT count(*) FROM public.reusable_questions rq WHERE rq.topic_id = @id::uuid)::bigint AS questions;

-- name: DeleteCustomTopic :execrows
DELETE FROM public.question_topics WHERE id = @id::uuid AND owner_id = @owner_id::uuid;
