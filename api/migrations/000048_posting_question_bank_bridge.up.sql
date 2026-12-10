BEGIN;

-- Bridge between Job Postings and the private reusable Question Bank (WS-1A Phase 2).
ALTER TABLE public.job_postings
    ADD COLUMN target_question_count integer NULL
        CHECK (target_question_count BETWEEN 1 AND 100),
    ADD COLUMN review_withdrawn_at timestamptz NULL;

-- Non-cascading provenance pointer from a posting snapshot question back to the reusable Question Bank.
ALTER TABLE public.core_questions
    ADD COLUMN source_bank_question_id uuid NULL
        REFERENCES public.reusable_questions(id) ON DELETE SET NULL;

-- Prevent importing the same Bank question twice into the same Job Description.
CREATE UNIQUE INDEX idx_core_questions_jd_source_bank_unique
    ON public.core_questions (jd_id, source_bank_question_id)
    WHERE source_bank_question_id IS NOT NULL;

COMMIT;
