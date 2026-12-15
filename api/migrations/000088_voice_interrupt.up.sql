-- KAN-419 (spec/SPEC-KAN-419-voice-live.md): the Admin switch for interrupting the interviewer by voice in practice
-- sessions (Azure Voice Live). Off by default, so a deployment changes nothing until an Admin turns it on.
ALTER TABLE public.business_settings
    ADD COLUMN voice_interrupt_enabled boolean NOT NULL DEFAULT false;
