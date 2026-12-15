-- Admin business settings: append-only versions, the current one is the highest version.

-- name: GetCurrentBusinessSettings :one
SELECT s.id, s.version, s.practice_price_coins, s.inventory_slot_price_coins, s.interview_slot_price_coins,
       s.marketplace_min_price_coins, s.marketplace_max_price_coins, s.core_questions, s.follow_ups_per_question,
       s.question_bank_size, s.min_questions_per_topic, s.abandoned_session_minutes, s.stale_recording_grace_minutes,
       s.reusable_question_bank_limit, s.max_active_job_postings, s.daily_ai_actions_limit, s.clarifications_per_question, s.clarifications_per_session, s.adaptive_interview, s.voice_interrupt_enabled,
       s.updated_by, COALESCE(u.name, '')::text AS updated_by_name, s.created_at
FROM public.business_settings s
LEFT JOIN public.users u ON u.id = s.updated_by
ORDER BY s.version DESC
LIMIT 1;

-- Serialises saves: the lock is held until the transaction ends, so the version read after it is the
-- version the insert follows.
-- name: LockBusinessSettingsSaves :exec
SELECT pg_advisory_xact_lock(hashtextextended('business_settings', 0));

-- name: CurrentBusinessSettingsVersion :one
SELECT COALESCE(max(version), 0)::integer FROM public.business_settings;

-- name: InsertBusinessSettings :one
INSERT INTO public.business_settings
    (version, practice_price_coins, inventory_slot_price_coins, interview_slot_price_coins,
     marketplace_min_price_coins, marketplace_max_price_coins, core_questions, follow_ups_per_question,
     question_bank_size, min_questions_per_topic, abandoned_session_minutes, stale_recording_grace_minutes,
     reusable_question_bank_limit, max_active_job_postings, daily_ai_actions_limit, clarifications_per_question, clarifications_per_session, adaptive_interview, voice_interrupt_enabled, updated_by)
VALUES (@version, @practice_price_coins, @inventory_slot_price_coins, @interview_slot_price_coins,
        @marketplace_min_price_coins, @marketplace_max_price_coins, @core_questions, @follow_ups_per_question,
        @question_bank_size, @min_questions_per_topic, @abandoned_session_minutes, @stale_recording_grace_minutes,
        @reusable_question_bank_limit, @max_active_job_postings, @daily_ai_actions_limit, @clarifications_per_question, @clarifications_per_session, @adaptive_interview, @voice_interrupt_enabled, @updated_by)
RETURNING id, version, practice_price_coins, inventory_slot_price_coins, interview_slot_price_coins,
          marketplace_min_price_coins, marketplace_max_price_coins, core_questions, follow_ups_per_question,
          question_bank_size, min_questions_per_topic, abandoned_session_minutes, stale_recording_grace_minutes,
          reusable_question_bank_limit, max_active_job_postings, daily_ai_actions_limit, clarifications_per_question,
          clarifications_per_session, adaptive_interview, voice_interrupt_enabled, updated_by, created_at;

-- name: GetBusinessSettingsAuthorName :one
SELECT COALESCE((SELECT name FROM public.users WHERE id = @user_id), '')::text;
