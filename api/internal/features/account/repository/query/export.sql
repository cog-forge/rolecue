-- name: ExportProfile :one
SELECT id, email, name, COALESCE(role, 'candidate')::text AS role, image, company_name, company_website, created_at
FROM public.users
WHERE id = @id;

-- name: ExportRoleProfiles :many
SELECT id, title, status, created_at
FROM public.role_profiles
WHERE candidate_id = @id
ORDER BY created_at, id;

-- The Candidate's own saved interview setups (KAN-231): practice through their Role Profiles, recruitment through
-- their Applications. Ids, choices and timestamps only; a recruitment row never holds an avatar or voice. Another
-- account's setup is never selected: the owner is always the Role Profile's or the Application's Candidate.
-- name: ExportInterviewSetups :many
SELECT s.id, s.type::text AS type, s.role_profile_id, s.application_id, s.avatar_id, s.voice_id, s.environment,
       s.created_at, s.updated_at
FROM public.interview_setups s
LEFT JOIN public.role_profiles rp ON rp.id = s.role_profile_id
LEFT JOIN public.applications a ON a.id = s.application_id
WHERE rp.candidate_id = @id OR a.candidate_id = @id
ORDER BY s.created_at, s.id;

-- name: ExportApplications :many
SELECT a.id, jp.title, a.status::text AS status, a.reject_reason, a.interview_deadline, a.created_at, a.updated_at, a.cv_path
FROM public.applications a
JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE a.candidate_id = @id
ORDER BY a.created_at, a.id;

-- A recording key is set only for a recording whose upload finished (record_status ready).
-- name: ExportInterviews :many
SELECT i.id, i.type::text AS type, i.application_id, i.started_at, i.completed_at, i.end_reason,
       i.score, i.score_outcome, i.feedback,
       CASE WHEN i.record_status = 'ready' THEN i.record_path END AS record_key
FROM public.interviews i
LEFT JOIN public.applications a ON a.id = i.application_id
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
WHERE a.candidate_id = @id OR rp.candidate_id = @id
ORDER BY i.started_at, i.id;

-- name: ExportTurns :many
SELECT ct.position, ct.kind, ct.question, ct.answer, ct.heard, ct.feedback, ct.asked_at, ct.answered_at,
       tt.input_mode AS telemetry_input_mode,
       tt.speaking_duration_ms AS telemetry_speaking_duration_ms,
       tt.client_thinking_ms AS telemetry_client_thinking_ms,
       tt.retake_count AS telemetry_retake_count,
       tt.replace_count AS telemetry_replace_count,
       tt.append_count AS telemetry_append_count,
       tt.repeat_count AS telemetry_repeat_count,
       tt.nudge_count AS telemetry_nudge_count,
       tt.low_confidence AS telemetry_low_confidence,
       tt.was_held AS telemetry_was_held,
       tt.had_reconnect AS telemetry_had_reconnect,
       tt.word_count AS telemetry_word_count
FROM public.conversation_turns ct
LEFT JOIN public.turn_telemetry tt ON tt.interview_id = ct.interview_id AND tt.position = ct.position
WHERE ct.interview_id = @interview_id
ORDER BY ct.position;

-- name: ExportScores :many
SELECT m.name AS metric, s.score, s.weight, s.evidence
FROM public.score_details s
JOIN public.metrics m ON m.id = s.metric_id
WHERE s.interview_id = @interview_id
ORDER BY m.name;

-- The rubric of a practice question is a system template, so its criterion names are not anyone's private
-- text; expected answers and scoring guides are never selected.
-- name: ExportCriteria :many
SELECT s.question_position, c.name AS criterion, m.name AS metric, s.points, c.max_points, s.evidence, s.feedback
FROM public.interview_criterion_scores s
JOIN public.rubric_criteria c ON c.id = s.rubric_criterion_id
JOIN public.metrics m ON m.id = c.metric_id
WHERE s.interview_id = @interview_id
ORDER BY s.question_position, c.position;

-- name: ExportPostings :many
SELECT id, title, status::text AS status, location, employment_type, salary_min, salary_max, salary_currency, created_at, published_at
FROM public.job_postings
WHERE recruiter_id = @id
ORDER BY created_at, id;

-- name: ExportReusableQuestions :many
SELECT id, source_type, content, tags, level_id, difficulty, rubric_id, expected_answer,
       is_active, import_count, last_imported_at, created_at, updated_at
FROM public.reusable_questions
WHERE owner_id = @id
ORDER BY created_at, id;

-- The Learning Roadmap of each of the Candidate's own Role Profiles (KAN-356): status and topics.
-- name: ExportRoadmaps :many
SELECT r.id, r.role_profile_id, r.generation_status
FROM public.roadmaps r
JOIN public.role_profiles rp ON rp.id = r.role_profile_id
WHERE rp.candidate_id = @id
ORDER BY r.created_at, r.id;

-- name: ExportRoadmapItems :many
SELECT ri.roadmap_id, ri.id, ri.title, ri.description, ri.position
FROM public.roadmap_items ri
JOIN public.roadmaps r ON r.id = ri.roadmap_id
JOIN public.role_profiles rp ON rp.id = r.role_profile_id
WHERE rp.candidate_id = @id
ORDER BY ri.roadmap_id, ri.position, ri.id;

-- The practice answers linked to those topics. Only the Candidate's own practice interviews of the same profile
-- count: a link on any other interview (which the writer never creates) is not exported. The score is read from the
-- question, as everywhere else; no question text, answer, expected answer or rubric is selected.
-- name: ExportRoadmapResults :many
SELECT ri.roadmap_id, ri.id AS topic_id, ra.interview_id, ra.question_position, iq.score, ra.created_at
FROM public.roadmap_assessments ra
JOIN public.roadmap_items ri ON ri.id = ra.roadmap_item_id
JOIN public.roadmaps r ON r.id = ri.roadmap_id
JOIN public.role_profiles rp ON rp.id = r.role_profile_id
JOIN public.interviews i ON i.id = ra.interview_id AND i.type = 'practice' AND i.role_profile_id = rp.id
JOIN public.interview_questions iq ON iq.interview_id = ra.interview_id AND iq.position = ra.question_position
WHERE rp.candidate_id = @id
ORDER BY ri.roadmap_id, i.started_at, ra.interview_id, ra.question_position;

-- name: ExportCandidateGoals :many
SELECT role_profile_id, weekly_sessions_target, target_score, target_date, priority_item_ids, created_at, updated_at
FROM public.candidate_goals
WHERE candidate_id = @id
ORDER BY created_at, role_profile_id;

-- name: ExportRecruiterGoals :many
SELECT job_posting_id, target_hires, target_deadline, min_score_threshold,
       target_applications, target_interviewed, target_qualified, created_at, updated_at
FROM public.recruiter_goals
WHERE recruiter_id = @id
ORDER BY created_at, job_posting_id;

-- The account's own coin balance; 0 when it never had a wallet.
-- name: ExportWalletBalance :one
SELECT COALESCE((SELECT balance FROM public.wallets WHERE user_id = @id), 0)::int AS balance;

-- The account's own payments and coin movements. The other side of a Marketplace trade is another
-- person, so only the direction is read, never an id.
-- name: ExportTransactions :many
SELECT id, description, amount, status::text AS status, payos_order_code, price_usd_cents, created_at,
       CASE WHEN "to" = sqlc.arg(id)::uuid::text THEN 'in' ELSE 'out' END::text AS direction
FROM public.transactions
WHERE "from" = sqlc.arg(id)::uuid::text OR "to" = sqlc.arg(id)::uuid::text
ORDER BY created_at, id;

-- name: ExportAvatars :many
SELECT a.id, a.name, a.personality, a.created_at, (s.created_by IS DISTINCT FROM sqlc.arg(id)::uuid)::bool AS purchased
FROM public.avatars a
JOIN public.inventories i ON i.id = a.inventory_id
JOIN public.avatar_assets s ON s.id = a.asset_id
WHERE i.user_id = @id
ORDER BY a.created_at, a.id;

-- The Marketplace listings the account wrote. The reviewer is an administrator and is not part of the copy.
-- name: ExportListings :many
SELECT id, title, description, default_personality, price_coins, status, rights_note, review_note, created_at, updated_at
FROM public.avatar_listings
WHERE seller_id = @id
ORDER BY created_at, id;
