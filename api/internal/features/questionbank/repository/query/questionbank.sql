-- name: GetRecruiterPosting :one
SELECT jp.jd_id, jp.status::text AS status, jp.review_submitted, jp.review_withdrawn_at,
       jp.target_question_count, jd.level_id
FROM public.job_postings jp
JOIN public.job_descriptions jd ON jd.id = jp.jd_id
WHERE jp.id = @id AND jp.recruiter_id = @recruiter_id;

-- Ids are random UUIDs, so this order is stable between reads but unrelated to generation order;
-- core_questions has no position column and the frozen schema must not change.
-- name: ListCoreQuestions :many
SELECT id, content
FROM public.core_questions
WHERE jd_id = @jd_id
ORDER BY id;

-- The Recruiter's view of the same bank, with each question's grading setup and whether its rubric can still
-- be used (KAN-329, KAN-331). The interview runtime keeps using ListCoreQuestions, which never selects
-- rubric_id or expected_answer. A rubric is permitted when it is a system rubric or one the Recruiter owns.
-- name: ListBankQuestions :many
SELECT cq.id, cq.content, cq.difficulty, cq.rubric_id, cq.expected_answer, cq.source_bank_question_id, cq.admin_comment,
       COALESCE(r.is_active, false)::boolean AS rubric_active,
       (r.id IS NOT NULL AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid))::boolean AS rubric_permitted
FROM public.core_questions cq
LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
WHERE cq.jd_id = @jd_id
ORDER BY cq.id;

-- name: GetBankQuestion :one
SELECT cq.id, cq.content, cq.difficulty, cq.rubric_id, cq.expected_answer, cq.source_bank_question_id, cq.admin_comment,
       COALESCE(r.is_active, false)::boolean AS rubric_active,
       (r.id IS NOT NULL AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid))::boolean AS rubric_permitted
FROM public.core_questions cq
LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
WHERE cq.id = @id;

-- Batched active-hash check to compute read-only "Saved in Bank" badges without mutating locked postings.
-- name: ListActiveBankHashesByOwner :many
SELECT normalized_hash
FROM public.reusable_questions
WHERE owner_id = @owner_id::uuid
  AND is_active = true
  AND normalized_hash = ANY(@hashes::text[]);

-- The readiness rule (KAN-331): every question needs a rubric that is active and permitted for the posting's
-- owner, and an expected answer that is not blank and within the bounds. The same predicate is repeated in
-- jobposting/repository/query/jobposting.sql and admin/moderation/repository/query/moderation.sql (sqlc has no
-- shared fragments); keep the three identical.
-- name: CountIncompleteGrading :one
SELECT count(*)::int
FROM public.core_questions cq
LEFT JOIN public.rubrics r ON r.id = cq.rubric_id
WHERE cq.jd_id = @jd_id
  AND NOT (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid)
           AND cq.expected_answer IS NOT NULL AND cq.expected_answer ~ '\S'
           AND char_length(cq.expected_answer) <= @max_runes::int
           AND cardinality(regexp_split_to_array(btrim(cq.expected_answer), '\s+')) <= @max_words::int);

-- A change to any question after the posting went to the Admin queue withdraws the submission, so the Admin
-- cannot approve content that changed after the Recruiter submitted it (the Admin's decision waits for the
-- posting lock these writes hold and then finds the posting no longer submitted).
-- name: WithdrawSubmission :exec
UPDATE public.job_postings
SET review_submitted = false,
    review_withdrawn_at = statement_timestamp()
WHERE id = @id AND review_submitted;

-- name: LockQuestionContent :one
SELECT cq.content
FROM public.core_questions cq
JOIN public.job_postings jp ON jp.jd_id = cq.jd_id
WHERE cq.id = @id AND jp.id = @posting_id
FOR UPDATE OF cq;

-- The rubrics a generation may choose from: active system templates first, then the Recruiter's own active
-- rubrics, newest change first, bounded by page_limit. The visibility rule is the one of the /rubrics API
-- (evaluation/repository/query/rubric.sql): system AND active, or owned. An archived rubric is never offered.
-- name: ListGenerationRubrics :many
SELECT r.id, r.name, r.description, r.question_type
FROM public.rubrics r
WHERE r.is_active AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid)
ORDER BY (r.scope = 'system') DESC, CASE WHEN r.scope = 'system' THEN r.name END, r.updated_at DESC, r.id
LIMIT @page_limit;

-- name: ListGenerationRubricCriteria :many
SELECT c.rubric_id, c.name, c.metric_id, m.name AS metric_name, c.max_points
FROM public.rubric_criteria c
JOIN public.metrics m ON m.id = c.metric_id
WHERE c.rubric_id = ANY(@rubric_ids::uuid[])
ORDER BY c.rubric_id, c.position;

-- name: CountCoreQuestions :one
SELECT count(*) FROM public.core_questions WHERE jd_id = @jd_id;

-- name: ListCoreQuestionContents :many
SELECT id, content FROM public.core_questions WHERE jd_id = @jd_id;

-- name: ListRequirementsForJD :many
SELECT name, target, COALESCE(type::text, '')::text AS type, evidence_text
FROM public.requirements
WHERE jd_id = @jd_id
ORDER BY name, id;

-- name: GetJDGenerationContext :one
SELECT jd.refinement_note, l.name AS level_name, l.description AS level_description
FROM public.job_descriptions jd
JOIN public.levels l ON l.id = jd.level_id
WHERE jd.id = @id;

-- Manual question authoring is allowed even when a posting has 0 questions (hybrid setup flow).
-- name: AddCoreQuestion :one
INSERT INTO public.core_questions (jd_id, content)
SELECT jp.jd_id, @content::text
FROM public.job_postings jp
WHERE jp.id = @posting_id AND jp.recruiter_id = @recruiter_id AND jp.status IN ('pending', 'rejected')
RETURNING id, content, rubric_id, expected_answer;

-- name: UpdateCoreQuestion :one
UPDATE public.core_questions cq
SET content = @content::text
FROM public.job_postings jp
WHERE cq.id = @id
  AND cq.jd_id = jp.jd_id
  AND jp.id = @posting_id
  AND jp.recruiter_id = @recruiter_id
  AND jp.status IN ('pending', 'rejected')
RETURNING cq.id, cq.content, cq.rubric_id, cq.expected_answer;

-- name: DeleteCoreQuestion :execrows
DELETE FROM public.core_questions cq
USING public.job_postings jp
WHERE cq.id = @id
  AND cq.jd_id = jp.jd_id
  AND jp.id = @posting_id
  AND jp.recruiter_id = @recruiter_id
  AND jp.status IN ('pending', 'rejected');

-- name: CandidateOwnsJD :one
SELECT EXISTS(
    SELECT 1 FROM public.role_profiles
    WHERE jd_id = @jd_id AND candidate_id = @candidate_id
);

-- name: LockEditablePosting :one
SELECT jd_id
FROM public.job_postings
WHERE id = @id AND recruiter_id = @recruiter_id AND status IN ('pending', 'rejected')
FOR UPDATE;

-- name: LockCandidateRoleProfile :one
SELECT jd_id
FROM public.role_profiles
WHERE jd_id = @jd_id AND candidate_id = @candidate_id
FOR UPDATE;

-- name: InsertCoreQuestions :many
INSERT INTO public.core_questions (jd_id, content)
SELECT @jd_id::uuid, unnest(@contents::text[])
RETURNING id, content;

-- Locks the generated rubric bindings that are still usable by this Recruiter (active, system or owned), so an
-- archive (which takes FOR UPDATE on the rubric) cannot land between this check and the insert.
-- name: LockUsableRubrics :many
SELECT r.id
FROM public.rubrics r
WHERE r.id = ANY(@rubric_ids::uuid[]) AND r.is_active AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid)
ORDER BY r.id
FOR SHARE;

-- A generated Recruiter bank: each question with its rubric (NULL when none was chosen or it stopped being
-- usable), expected answer (NULL when none) and difficulty (an empty one is medium, KAN-412). The arrays are
-- parallel; an empty rubric id means none.
-- A Roadmap practice bank also carries each question's topic in the parallel item_ids array (an empty id, or no
-- array at all, means no topic); the database checks that the topic belongs to the profile of the job
-- description (migration 000035).
-- name: InsertGradedCoreQuestions :many
INSERT INTO public.core_questions (jd_id, content, rubric_id, expected_answer, roadmap_item_id, difficulty)
SELECT @jd_id::uuid, (@contents::text[])[i],
       (SELECT r.id FROM public.rubrics r
        WHERE r.id = NULLIF((@rubric_ids::text[])[i], '')::uuid AND r.is_active AND (r.scope = 'system' OR r.owner_id = @recruiter_id::uuid)),
       NULLIF((@expected_answers::text[])[i], ''),
       NULLIF((@item_ids::text[])[i], '')::uuid,
       COALESCE(NULLIF((@difficulties::text[])[i], ''), 'medium')
FROM generate_series(1, cardinality(@contents::text[])) AS i
ORDER BY i
RETURNING id, content, rubric_id, expected_answer;

-- name: LockQuestionForEdit :one
SELECT cq.id
FROM public.core_questions cq
JOIN public.job_postings jp ON jp.jd_id = cq.jd_id
WHERE cq.id = @id AND jp.id = @posting_id
FOR UPDATE OF cq;

-- Whether any interview, of any type, was ever created for the profile that owns the job description.
-- name: JDHasPracticeInterviews :one
SELECT EXISTS (
    SELECT 1 FROM public.interviews i JOIN public.role_profiles rp ON rp.id = i.role_profile_id WHERE rp.jd_id = @jd_id
);

-- name: CountTopicCoreQuestions :one
SELECT count(*) FROM public.core_questions WHERE jd_id = @jd_id AND roadmap_item_id = @roadmap_item_id;

-- name: DeleteJDCoreQuestions :exec
DELETE FROM public.core_questions WHERE jd_id = @jd_id;

-- name: QuestionInUse :one
SELECT EXISTS (SELECT 1 FROM public.interview_questions WHERE core_question_id = @id);

-- name: WriteQuestionGrading :exec
UPDATE public.core_questions
SET content = @content::text,
    difficulty = @difficulty::text,
    rubric_id = sqlc.narg(rubric_id)::uuid,
    expected_answer = sqlc.narg(expected_answer)::text,
    source_bank_question_id = CASE WHEN @clear_source_bank_link::boolean THEN NULL ELSE source_bank_question_id END,
    -- The approved explanation belongs to the exact wording the recruiter approved (KAN-414): new wording drops it
    -- together with the link to the bank question it came from.
    clarification = CASE WHEN @clear_source_bank_link::boolean THEN NULL ELSE clarification END,
    follow_up_probes = CASE WHEN @clear_source_bank_link::boolean THEN '{}'::text[] ELSE follow_up_probes END,
    red_flags = CASE WHEN @clear_source_bank_link::boolean THEN '{}'::text[] ELSE red_flags END
WHERE id = @id;

-- Unlocked rubric-id discovery before Global Lock Hierarchy step 3 (LockUsableRubrics -> LockImportBankQuestions).
-- name: ListBankRubricIDsForImport :many
SELECT DISTINCT rubric_id
FROM public.reusable_questions
WHERE owner_id = @owner_id::uuid
  AND id = ANY(@ids::uuid[])
  AND rubric_id IS NOT NULL
ORDER BY rubric_id;

-- Step 4 of Global Lock Hierarchy: FOR NO KEY UPDATE does not block FK FOR KEY SHARE on reusable_questions.
-- name: LockImportBankQuestions :many
SELECT rq.id, rq.content, rq.difficulty, rq.rubric_id, rq.expected_answer, rq.is_active,
       COALESCE(rq.clarification, '')::text AS clarification,
       (r.id IS NOT NULL AND r.is_active AND (r.scope = 'system' OR r.owner_id = @owner_id::uuid))::boolean AS rubric_usable
FROM public.reusable_questions rq
LEFT JOIN public.rubrics r ON r.id = rq.rubric_id
WHERE rq.owner_id = @owner_id::uuid
  AND rq.id = ANY(@ids::uuid[])
ORDER BY rq.id
FOR NO KEY UPDATE OF rq;

-- name: ListExistingCoreQuestionsForImport :many
SELECT id, content, source_bank_question_id
FROM public.core_questions
WHERE jd_id = @jd_id::uuid
ORDER BY id;

-- A Bank question without a difficulty is snapshotted as medium (KAN-412).
-- name: InsertImportedCoreQuestions :exec
INSERT INTO public.core_questions (jd_id, content, rubric_id, expected_answer, source_bank_question_id, difficulty, clarification, follow_up_probes, red_flags)
SELECT @jd_id::uuid,
       (@contents::text[])[i],
       NULLIF((@rubric_ids::text[])[i], '')::uuid,
       NULLIF((@expected_answers::text[])[i], ''),
       NULLIF((@source_bank_ids::text[])[i], '')::uuid,
       COALESCE(NULLIF((@difficulties::text[])[i], ''), 'medium'),
       NULLIF((@clarifications::text[])[i], ''),
       -- The grading hints are copied with the question, so a later Bank edit does not reach the posting.
       COALESCE((SELECT rq.follow_up_probes FROM public.reusable_questions rq WHERE rq.id = NULLIF((@source_bank_ids::text[])[i], '')::uuid), '{}'),
       COALESCE((SELECT rq.red_flags FROM public.reusable_questions rq WHERE rq.id = NULLIF((@source_bank_ids::text[])[i], '')::uuid), '{}')
FROM generate_series(1, cardinality(@contents::text[])) AS i
ORDER BY i;

-- Monotonic usage counter increment: never touches updated_at so optimistic-concurrency tokens stay valid.
-- name: IncrementBankImportCounts :exec
UPDATE public.reusable_questions
SET import_count = import_count + 1,
    last_imported_at = statement_timestamp()
WHERE owner_id = @owner_id::uuid
  AND id = ANY(@ids::uuid[]);

-- The difficulty steps the bank has per metric, through each question's rubric criteria (KAN-412): the input
-- of the "no hard question for metric X" hint. Like the coverage bank it joins the rubric as it is.
-- name: ListMetricDifficulties :many
SELECT m.id AS metric_id, m.name AS metric_name,
       array_agg(DISTINCT cq.difficulty ORDER BY cq.difficulty)::text[] AS difficulties
FROM public.core_questions cq
JOIN public.rubric_criteria rc ON rc.rubric_id = cq.rubric_id
JOIN public.metrics m ON m.id = rc.metric_id
WHERE cq.jd_id = @jd_id
GROUP BY m.id, m.name
ORDER BY m.name, m.id;
