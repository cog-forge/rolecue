-- A recruiter can ask for a higher Question Bank limit; an Admin approves (which sets the account override) or rejects.
CREATE TABLE public.bank_limit_requests (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    key             text NOT NULL REFERENCES public.entitlement_definitions(key) ON DELETE CASCADE,
    current_limit   integer NOT NULL CHECK (current_limit >= 0),
    requested_value integer NOT NULL CHECK (requested_value > 0),
    reason          text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
    status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    granted_value   integer CHECK (granted_value IS NULL OR granted_value > 0),
    decision_note   text CHECK (decision_note IS NULL OR char_length(decision_note) <= 500),
    decided_by      uuid REFERENCES public.users(id),
    decided_at      timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);
-- One open request per account and limit.
CREATE UNIQUE INDEX bank_limit_requests_one_pending ON public.bank_limit_requests (owner_id, key) WHERE status = 'pending';
CREATE INDEX bank_limit_requests_status_created ON public.bank_limit_requests (status, created_at DESC);
CREATE INDEX bank_limit_requests_owner ON public.bank_limit_requests (owner_id, created_at DESC);
