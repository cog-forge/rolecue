-- Phase 2B partial indexes for Reusable Bank empirical calibration, anomaly detection, and voice/STT health.

CREATE INDEX IF NOT EXISTS idx_core_questions_source_bank
    ON public.core_questions (source_bank_question_id)
    WHERE source_bank_question_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_interviews_eval_failed_recent
    ON public.interviews (completed_at DESC)
    WHERE evaluation_status = 'failed';

CREATE INDEX IF NOT EXISTS idx_interviews_injection_recent
    ON public.interviews (completed_at DESC)
    WHERE injection_flagged = true;

CREATE INDEX IF NOT EXISTS idx_interview_questions_stt_failed
    ON public.interview_questions (stt_failed_at)
    WHERE stt_failed_at IS NOT NULL;
