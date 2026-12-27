-- name: GetAccount :one
SELECT id, email, COALESCE(role, 'candidate')::text AS role
FROM public.users
WHERE id = @id;

-- Locks the user row for the erasure transaction. No row means the account is already gone.
-- name: LockAccountForErasure :one
SELECT email, profile_photo_key
FROM public.users
WHERE id = @id
FOR UPDATE;

-- Live Job Postings ('open', 'intake_closed') and every Application on a Recruiter's postings, decided or not.
-- name: CountActiveWork :one
SELECT
  (SELECT count(*) FROM public.job_postings op WHERE op.recruiter_id = @id AND op.status IN ('open', 'intake_closed'))::bigint AS open_postings,
  (SELECT count(*) FROM public.applications a JOIN public.job_postings jp ON jp.id = a.job_posting_id
     WHERE jp.recruiter_id = @id)::bigint AS applications_in_progress;

-- name: HasPassword :one
SELECT EXISTS (SELECT 1 FROM public.accounts
  WHERE user_id = @id AND provider_id = 'credential' AND password IS NOT NULL AND password <> '')::boolean;

-- A PayOS order that may still be paid: erasing now would take the money and leave no wallet to credit. An
-- older order no longer blocks; a payment arriving for it is closed as failed for manual reconciliation.
-- name: HasPendingDeposit :one
SELECT EXISTS (SELECT 1 FROM public.transactions
  WHERE "to" = (@id::uuid)::text AND status = 'pending' AND payos_order_code IS NOT NULL
    AND created_at > statement_timestamp() - interval '24 hours')::boolean;

-- name: GetWalletBalance :one
SELECT COALESCE((SELECT balance FROM public.wallets WHERE user_id = @id), 0)::integer;

-- name: LockWalletBalance :one
SELECT balance FROM public.wallets WHERE user_id = @id FOR UPDATE;

-- Every object key the account owns that no one else can reference: CVs, recordings, JD PDFs and the keys of
-- issued upload grants. Avatar models are not listed: a model object can be shared with other accounts (a copy
-- bought from a listing), so its deletion is decided inside the erasure transaction (DeleteOrphanAssets) and the
-- object is removed only after the commit. The interview subquery repeats ListOwnedInterviewIDs (sqlc has no shared fragments); keep the two
-- identical.
-- name: ListStorageKeys :many
SELECT a.cv_path AS key FROM public.applications a
 WHERE a.cv_path IS NOT NULL
   AND (a.candidate_id = @id OR a.job_posting_id IN (SELECT jp.id FROM public.job_postings jp WHERE jp.recruiter_id = @id))
UNION
SELECT i.record_path FROM public.interviews i
 WHERE i.record_path IS NOT NULL
   AND i.id IN (
     SELECT oi.id FROM public.interviews oi
     WHERE oi.application_id IN (
             SELECT a.id FROM public.applications a
             WHERE a.candidate_id = @id
                OR a.job_posting_id IN (SELECT jp.id FROM public.job_postings jp WHERE jp.recruiter_id = @id))
        OR oi.role_profile_id IN (SELECT rp.id FROM public.role_profiles rp WHERE rp.candidate_id = @id))
UNION
SELECT jd.content_path FROM public.job_descriptions jd
 WHERE jd.content_path IS NOT NULL
   AND jd.id IN (SELECT rp.jd_id FROM public.role_profiles rp WHERE rp.candidate_id = @id
                 UNION SELECT jp.jd_id FROM public.job_postings jp WHERE jp.recruiter_id = @id)
UNION
SELECT g.key::text FROM public.upload_grants g WHERE g.owner_id = @id;

-- The interviews that disappear with the account: its own Applications, the Applications on its Job Postings
-- and its practice Role Profiles.
-- name: ListOwnedInterviewIDs :many
SELECT i.id
FROM public.interviews i
WHERE i.application_id IN (
        SELECT a.id FROM public.applications a
        WHERE a.candidate_id = @id
           OR a.job_posting_id IN (SELECT jp.id FROM public.job_postings jp WHERE jp.recruiter_id = @id))
   OR i.role_profile_id IN (SELECT rp.id FROM public.role_profiles rp WHERE rp.candidate_id = @id);

-- name: ListOwnedJobDescriptionIDs :many
SELECT rp.jd_id FROM public.role_profiles rp WHERE rp.candidate_id = @id
UNION SELECT jp.jd_id FROM public.job_postings jp WHERE jp.recruiter_id = @id;

-- An interview the Candidate used stays counted as a used slot of the Recruiter's posting: the number is kept
-- on the posting (no personal data) before the rows that carried it are deleted.
-- name: KeepUsedInterviewSlots :exec
UPDATE public.job_postings jp SET erased_interviews = jp.erased_interviews + used.n
FROM (SELECT a.job_posting_id, count(*)::int AS n
        FROM public.interviews i JOIN public.applications a ON a.id = i.application_id
       WHERE a.candidate_id = @id GROUP BY a.job_posting_id) used
WHERE jp.id = used.job_posting_id AND jp.recruiter_id <> @id;

-- The turns are tombstoned before they are deleted so the text is gone from any copy of the rows that
-- outlives the delete (replicas read at the snapshot, long-running readers).
-- name: TombstoneConversationTurns :exec
UPDATE public.conversation_turns SET question = @tombstone::text,
    answer = CASE WHEN answer IS NULL THEN NULL ELSE @tombstone::text END,
    heard = CASE WHEN heard IS NULL THEN NULL ELSE @tombstone::text END,
    feedback = CASE WHEN feedback IS NULL THEN NULL ELSE @tombstone::text END
WHERE interview_id = ANY(@interview_ids::uuid[]);

-- Criterion results quote the answers too (KAN-335): tombstoned, then deleted before the interview's
-- questions and turns they reference.
-- name: TombstoneCriterionScores :exec
UPDATE public.interview_criterion_scores SET
    evidence = CASE WHEN evidence IS NULL THEN NULL ELSE @tombstone::text END,
    feedback = CASE WHEN feedback IS NULL THEN NULL ELSE @tombstone::text END
WHERE interview_id = ANY(@interview_ids::uuid[]);

-- name: DeleteCriterionScores :exec
DELETE FROM public.interview_criterion_scores WHERE interview_id = ANY(@interview_ids::uuid[]);

-- name: DeleteScoreDetails :exec
DELETE FROM public.score_details WHERE interview_id = ANY(@interview_ids::uuid[]);

-- Roadmap links point at an interview question; they carry no text, but they go first and by name, so the order
-- does not rest on the cascade of the foreign key (KAN-356). The topics they point at are deleted later with
-- their Roadmap.
-- name: DeleteRoadmapAssessments :exec
DELETE FROM public.roadmap_assessments WHERE interview_id = ANY(@interview_ids::uuid[]);

-- name: DeleteInterviewQuestions :exec
DELETE FROM public.interview_questions WHERE interview_id = ANY(@interview_ids::uuid[]);

-- name: DeleteTurnTelemetry :exec
DELETE FROM public.turn_telemetry WHERE interview_id = ANY(@interview_ids::uuid[]);

-- name: DeleteConversationTurns :exec
DELETE FROM public.conversation_turns WHERE interview_id = ANY(@interview_ids::uuid[]);

-- name: DeleteInterviews :exec
DELETE FROM public.interviews WHERE id = ANY(@interview_ids::uuid[]);

-- Rows of other accounts that point at this account's avatars lose the pointer, not the row.
-- name: DetachInterviewAvatars :exec
UPDATE public.interviews SET avatar_id = NULL
WHERE avatar_id IN (SELECT av.id FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id WHERE inv.user_id = @id);

-- name: DetachPostingRequiredAvatars :exec
UPDATE public.job_postings SET required_avatar_id = NULL
WHERE required_avatar_id IN (SELECT av.id FROM public.avatars av JOIN public.inventories inv ON inv.id = av.inventory_id WHERE inv.user_id = @id);

-- name: DeleteOwnedApplications :exec
DELETE FROM public.applications
WHERE candidate_id = @id OR job_posting_id IN (SELECT jp.id FROM public.job_postings jp WHERE jp.recruiter_id = @id);

-- name: DeleteOwnedPostingMetrics :exec
DELETE FROM public.metrics_percentage WHERE job_posting_id IN (SELECT jp.id FROM public.job_postings jp WHERE jp.recruiter_id = @id);

-- name: DeleteOwnedRecruiterGoals :exec
DELETE FROM public.recruiter_goals WHERE recruiter_id = @id;

-- name: DeleteOwnedJobPostings :exec
DELETE FROM public.job_postings WHERE recruiter_id = @id;

-- A Roadmap and its topics go after the interviews (a focused interview restricts its topic) and before the Role
-- Profile; bank questions that pointed at a topic lose the pointer (ON DELETE SET NULL) and are deleted with the Job
-- Description right after (KAN-356).
-- name: DeleteOwnedRoadmaps :exec
DELETE FROM public.roadmaps WHERE role_profile_id IN (SELECT rp.id FROM public.role_profiles rp WHERE rp.candidate_id = @id);

-- name: DeleteOwnedCandidateGoals :exec
DELETE FROM public.candidate_goals WHERE candidate_id = @id;

-- name: DeleteOwnedRoleProfiles :exec
DELETE FROM public.role_profiles WHERE candidate_id = @id;

-- name: DeleteCoreQuestions :exec
DELETE FROM public.core_questions WHERE jd_id = ANY(@jd_ids::uuid[]);

-- name: DeleteRequirements :exec
DELETE FROM public.requirements WHERE jd_id = ANY(@jd_ids::uuid[]);

-- name: DeleteJobDescriptions :exec
DELETE FROM public.job_descriptions WHERE id = ANY(@jd_ids::uuid[]);

-- Marketplace listings of the account go with it (a listing is the seller's own data); buyers' avatars and the
-- asset they use are not touched. Runs before the avatars so the assets can be checked for orphans. The asset ids
-- come back so the assets only a listing kept alive are cleaned up too.
-- name: DeleteOwnedListings :many
DELETE FROM public.avatar_listings WHERE seller_id = @id
RETURNING asset_id;

-- The asset ids come back so DeleteOrphanAssets can clean up what only these avatars used.
-- name: DeleteOwnedAvatars :many
DELETE FROM public.avatars WHERE inventory_id IN (SELECT inv.id FROM public.inventories inv WHERE inv.user_id = @id)
RETURNING asset_id;

-- Locks the candidate assets (the ones the account's avatars and listings used and the ones it created) FOR UPDATE.
-- Checkout locks an asset FOR SHARE before it grants an avatar, so a purchase in flight finishes first and the
-- reference check in DeleteOrphanAssets, a separate statement with its own snapshot, sees its new avatar. This is
-- a statement of its own on purpose: inside one DELETE a row that had to wait for a lock is re-checked with the
-- old snapshot for the other tables. Lock order: user row, the listing, the avatar, then the asset, as checkout.
-- name: LockCandidateAssets :exec
SELECT s.id FROM public.avatar_assets s
WHERE s.id = ANY(@asset_ids::uuid[]) OR s.created_by = @id
ORDER BY s.id
FOR UPDATE;

-- Assets of the erased account that nothing references any more: the ones its deleted avatars and listings used and
-- the ones it created. An asset another account's avatar or listing still uses stays, with created_by set NULL by
-- the FK. The object keys of the rows really deleted come back: they are the only objects that may be removed, and
-- only after the commit and a recheck by key (ModelKeyInUse).
-- name: DeleteOrphanAssets :many
DELETE FROM public.avatar_assets s
WHERE (s.id = ANY(@asset_ids::uuid[]) OR s.created_by = @id)
  AND NOT EXISTS (SELECT 1 FROM public.avatars a WHERE a.asset_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM public.avatar_listings l WHERE l.asset_id = s.id)
RETURNING s.model_path;

-- Whether any asset still stores this object key. Legacy rows may share one key, so an object is deleted only when
-- this is false.
-- name: ModelKeyInUse :one
SELECT EXISTS (SELECT 1 FROM public.avatar_assets WHERE model_path = @model_path);

-- name: DeleteOwnedInventories :exec
DELETE FROM public.inventories WHERE user_id = @id;

-- name: DeleteOwnedWallets :exec
DELETE FROM public.wallets WHERE user_id = @id;

-- name: DeleteOwnedVerifications :exec
DELETE FROM public.verifications WHERE user_id = @id OR lower(identifier) = lower(@email::text);

-- name: DeleteOwnedReusableQuestions :exec
DELETE FROM public.reusable_questions WHERE owner_id = @id;

-- sessions, accounts, two_factors and upload_grants go with the user row (ON DELETE CASCADE).
-- name: DeleteAccount :exec
DELETE FROM public.users WHERE id = @id;

-- The intake_closed postings the account applied to. Deleting its Applications may leave such a posting with
-- no live Application, and nothing else would then run its terminal close and refund (decision, expiry and
-- close intake are the only other triggers).
-- name: ListCandidateIntakeClosedPostings :many
SELECT DISTINCT a.job_posting_id
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE a.candidate_id = @id AND jp.status = 'intake_closed';
