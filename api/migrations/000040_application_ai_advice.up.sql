BEGIN;

-- The AI hiring advice a Recruiter asked for on an interviewed Application: the decision model's verdict and
-- the reasons that go with it. One row per Application, written once, so asking again costs nothing. It is
-- advice only and never changes the Application; it goes with the Application when that is erased.
CREATE TABLE public.application_ai_advice (
    application_id uuid PRIMARY KEY REFERENCES public.applications(id) ON DELETE CASCADE,
    verdict text NOT NULL CHECK (verdict IN ('hire', 'no_hire')),
    confidence numeric(3, 2) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    summary text NOT NULL,
    strengths text[] NOT NULL DEFAULT '{}',
    concerns text[] NOT NULL DEFAULT '{}',
    explanation_source text NOT NULL CHECK (explanation_source IN ('model', 'scores')),
    decision_model text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
