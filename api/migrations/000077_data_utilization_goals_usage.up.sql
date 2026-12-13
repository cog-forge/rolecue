-- Phase 1 Data Utilization, Personalization Goals, Turn Telemetry, and Per-Account Usage.

BEGIN;

-- 1. Per-question telemetry captured once per confirmed/skipped conversation turn.
-- Separated from conversation_turns so numeric telemetry stays decoupled from transcript retention
-- and never leaks into Recruiter per-candidate endpoints (Fairness Boundary).
CREATE TABLE public.turn_telemetry (
    interview_id uuid NOT NULL,
    position integer NOT NULL CHECK (position >= 1),
    input_mode text NOT NULL CHECK (input_mode IN ('voice', 'text', 'skipped')),
    speaking_duration_ms integer NULL CHECK (speaking_duration_ms IS NULL OR speaking_duration_ms >= 0),
    client_thinking_ms integer NULL CHECK (client_thinking_ms IS NULL OR client_thinking_ms >= 0),
    retake_count integer NOT NULL DEFAULT 0 CHECK (retake_count >= 0),
    replace_count integer NOT NULL DEFAULT 0 CHECK (replace_count >= 0),
    append_count integer NOT NULL DEFAULT 0 CHECK (append_count >= 0),
    repeat_count integer NOT NULL DEFAULT 0 CHECK (repeat_count >= 0),
    nudge_count integer NOT NULL DEFAULT 0 CHECK (nudge_count >= 0),
    low_confidence boolean NOT NULL DEFAULT false,
    was_held boolean NOT NULL DEFAULT false,
    had_reconnect boolean NOT NULL DEFAULT false,
    word_count integer NOT NULL DEFAULT 0 CHECK (word_count >= 0),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (interview_id, position),
    CONSTRAINT turn_telemetry_turn_fk
        FOREIGN KEY (interview_id, position)
        REFERENCES public.conversation_turns (interview_id, position)
        ON DELETE CASCADE
);

-- 2. Preserve draft telemetry on answer_drafts until ConfirmDraft copies it to turn_telemetry.
ALTER TABLE public.answer_drafts
    ADD COLUMN replace_count integer NOT NULL DEFAULT 0 CHECK (replace_count >= 0),
    ADD COLUMN append_count integer NOT NULL DEFAULT 0 CHECK (append_count >= 0),
    ADD COLUMN client_thinking_ms integer NULL CHECK (client_thinking_ms IS NULL OR client_thinking_ms >= 0),
    ADD COLUMN was_held boolean NOT NULL DEFAULT false;

-- 3. Candidate practice goals (1-to-1 with a Role Profile).
CREATE TABLE public.candidate_goals (
    role_profile_id uuid PRIMARY KEY REFERENCES public.role_profiles (id) ON DELETE CASCADE,
    candidate_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    weekly_sessions_target integer NOT NULL DEFAULT 3 CHECK (weekly_sessions_target BETWEEN 1 AND 21),
    target_score numeric(5, 2) NOT NULL DEFAULT 80.00 CHECK (target_score BETWEEN 1 AND 100),
    target_date date NULL,
    priority_item_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX idx_candidate_goals_candidate_id ON public.candidate_goals (candidate_id);

-- 4. Recruiter hiring goals (1-to-1 with a Job Posting).
CREATE TABLE public.recruiter_goals (
    job_posting_id uuid PRIMARY KEY REFERENCES public.job_postings (id) ON DELETE CASCADE,
    recruiter_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    target_hires integer NOT NULL CHECK (target_hires >= 1),
    target_deadline date NOT NULL,
    min_score_threshold numeric(5, 2) NOT NULL DEFAULT 75.00 CHECK (min_score_threshold BETWEEN 1 AND 100),
    target_applications integer NULL CHECK (target_applications IS NULL OR target_applications >= 1),
    target_interviewed integer NULL CHECK (target_interviewed IS NULL OR target_interviewed >= 1),
    target_qualified integer NULL CHECK (target_qualified IS NULL OR target_qualified >= 1),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX idx_recruiter_goals_recruiter_id ON public.recruiter_goals (recruiter_id);

-- 5. Dual attribution on ai_usage_calls (actor vs billed account) with ON DELETE SET NULL
-- so account erasure removes PII links without losing financial ledger rows.
ALTER TABLE public.ai_usage_calls
    ADD COLUMN actor_user_id uuid NULL REFERENCES public.users (id) ON DELETE SET NULL,
    ADD COLUMN billed_user_id uuid NULL REFERENCES public.users (id) ON DELETE SET NULL;

CREATE INDEX idx_ai_usage_calls_billed_sent
    ON public.ai_usage_calls (billed_user_id, sent_at DESC)
    WHERE billed_user_id IS NOT NULL;

CREATE INDEX idx_ai_usage_calls_actor_sent
    ON public.ai_usage_calls (actor_user_id, sent_at DESC)
    WHERE actor_user_id IS NOT NULL;

CREATE INDEX idx_interviews_profile_eval
    ON public.interviews (role_profile_id, completed_at DESC)
    WHERE type = 'practice' AND evaluation_status = 'completed' AND NOT injection_flagged;

-- One-time backfill for existing interview-linked AI usage calls.
UPDATE public.ai_usage_calls c
SET actor_user_id = COALESCE(rp.candidate_id, a.candidate_id),
    billed_user_id = CASE
        WHEN i.type = 'recruitment' THEN jp.recruiter_id
        ELSE rp.candidate_id
    END
FROM public.interviews i
LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
LEFT JOIN public.applications a ON a.id = i.application_id
LEFT JOIN public.job_postings jp ON jp.id = a.job_posting_id
WHERE c.interview_id = i.id
  AND c.actor_user_id IS NULL
  AND c.billed_user_id IS NULL;

COMMIT;
