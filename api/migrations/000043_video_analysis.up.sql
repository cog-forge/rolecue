BEGIN;

-- The AI analysis of a Candidate's recruitment recording, started only when the owning Recruiter asks. One
-- row per Application: queued by the request, started and polled by the System Handler, then kept as the
-- result. A failed row can be asked for again (attempts counts the tries); a succeeded row is final.
-- events holds the observations as the model returned them, cleaned and capped; usage holds the billed
-- amounts. The row goes with the Application when that is erased, and with the recording at retention.
CREATE TABLE public.application_video_analyses (
    application_id uuid PRIMARY KEY REFERENCES public.applications(id) ON DELETE CASCADE,
    interview_id uuid NOT NULL REFERENCES public.interviews(id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
    requested_by uuid NOT NULL,
    attempts integer NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 1 AND 3),
    operation_url text,
    summary text,
    events jsonb NOT NULL DEFAULT '[]'::jsonb,
    usage jsonb,
    failure_reason text,
    requested_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at timestamptz,
    finished_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT application_video_analyses_result_check CHECK (status <> 'succeeded' OR (summary IS NOT NULL AND finished_at IS NOT NULL)),
    CONSTRAINT application_video_analyses_running_check CHECK (status <> 'running' OR (operation_url IS NOT NULL AND started_at IS NOT NULL))
);

-- The System Handler only looks at the rows still in flight.
CREATE INDEX application_video_analyses_open_idx ON public.application_video_analyses (requested_at)
    WHERE status IN ('queued', 'running');

-- A Recruiter reading an analysis is audited like a recording or transcript read.
ALTER TABLE public.recruiter_access_audit DROP CONSTRAINT recruiter_access_audit_action_check;
ALTER TABLE public.recruiter_access_audit ADD CONSTRAINT recruiter_access_audit_action_check
    CHECK (action IN ('recording_view', 'transcript_view', 'video_analysis_view'));

COMMIT;
