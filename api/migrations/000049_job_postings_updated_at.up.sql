-- Track last recruiter/moderation modification timestamp on job_postings so
-- My Job Postings can display Updated At and default-sort by updated_at DESC, created_at DESC.
ALTER TABLE public.job_postings
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE public.job_postings
SET updated_at = created_at;

CREATE OR REPLACE FUNCTION public.touch_job_posting_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := GREATEST(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_job_postings_updated_at
    BEFORE UPDATE ON public.job_postings
    FOR EACH ROW
    EXECUTE FUNCTION public.touch_job_posting_updated_at();

CREATE OR REPLACE FUNCTION public.touch_job_posting_on_core_question_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    target_jd uuid;
BEGIN
    target_jd := COALESCE(NEW.jd_id, OLD.jd_id);
    UPDATE public.job_postings
    SET updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
    WHERE jd_id = target_jd;
    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_core_questions_touch_job_posting
    AFTER INSERT OR UPDATE OR DELETE ON public.core_questions
    FOR EACH ROW
    EXECUTE FUNCTION public.touch_job_posting_on_core_question_change();

CREATE INDEX job_postings_recruiter_updated_idx
    ON public.job_postings (recruiter_id, updated_at DESC, created_at DESC, id DESC);
