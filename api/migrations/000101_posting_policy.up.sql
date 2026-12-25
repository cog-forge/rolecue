-- The Job Posting Policy (api/internal/pkg/postingpolicy) in the review flow: which version the Recruiter
-- accepted, which rules a rejection cites, what the AI review found and who decided.
--
--   job_postings.policy_accepted_at/_version  set by every submit or resubmit for review. Both NULL for postings
--                                             submitted before the policy existed.
--   job_postings.reject_rule_ids              the rules the active rejection cites, next to reject_reason; empty
--                                             for a posting that is not rejected and for older rejections.
--   posting_ai_reviews                        every AI review an Admin ran. submission_count ties it to one
--                                             submission: a resubmitted posting needs a new review.
--   posting_moderation_decisions              every approval and rejection. Decisions made before this
--                                             migration are not in it.
BEGIN;

ALTER TABLE public.job_postings
    ADD COLUMN policy_accepted_at timestamptz,
    ADD COLUMN policy_accepted_version text,
    ADD COLUMN reject_rule_ids text[] NOT NULL DEFAULT '{}',
    ADD CONSTRAINT job_postings_policy_accepted_chk
        CHECK ((policy_accepted_at IS NULL) = (policy_accepted_version IS NULL));

CREATE TABLE public.posting_ai_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_posting_id uuid NOT NULL REFERENCES public.job_postings(id) ON DELETE CASCADE,
    submission_count integer NOT NULL,
    policy_version text NOT NULL,
    result jsonb NOT NULL,
    requested_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX posting_ai_reviews_posting_idx
    ON public.posting_ai_reviews (job_posting_id, submission_count, created_at DESC);

CREATE TABLE public.posting_moderation_decisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_posting_id uuid NOT NULL REFERENCES public.job_postings(id) ON DELETE CASCADE,
    admin_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
    rule_ids text[] NOT NULL DEFAULT '{}',
    reason text,
    policy_version text NOT NULL,
    submission_count integer NOT NULL,
    ai_review_id uuid REFERENCES public.posting_ai_reviews(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT posting_moderation_decisions_reason_chk
        CHECK ((decision = 'rejected') = (reason IS NOT NULL))
);
CREATE INDEX posting_moderation_decisions_posting_idx
    ON public.posting_moderation_decisions (job_posting_id, created_at DESC);

COMMIT;
