BEGIN;

DELETE FROM public.recruiter_access_audit WHERE action = 'video_analysis_view';
ALTER TABLE public.recruiter_access_audit DROP CONSTRAINT recruiter_access_audit_action_check;
ALTER TABLE public.recruiter_access_audit ADD CONSTRAINT recruiter_access_audit_action_check
    CHECK (action IN ('recording_view', 'transcript_view'));

DROP TABLE public.application_video_analyses;

COMMIT;
