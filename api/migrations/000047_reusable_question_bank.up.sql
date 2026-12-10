BEGIN;

-- Private reusable Question Bank (WS-1A). Each user owns an isolated container of reusable questions;
-- no shared/admin bank exists. source_type supports manual authoring, saves from Job Postings, and
-- future Candidate practice saves (Phase 5) without schema churn.
CREATE TABLE public.reusable_questions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    source_type text NOT NULL DEFAULT 'manual'
        CHECK (source_type IN ('manual', 'job_posting', 'practice_interview')),
    content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
    normalized_hash text NOT NULL CHECK (char_length(normalized_hash) = 64),
    search_tokens text[] NOT NULL DEFAULT '{}',
    tags text[] NOT NULL DEFAULT '{}',
    level_id uuid NULL REFERENCES public.levels(id),
    difficulty text NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    rubric_id uuid NULL REFERENCES public.rubrics(id) ON DELETE SET NULL,
    expected_answer text NULL CHECK (expected_answer IS NULL OR char_length(expected_answer) <= 1000),
    is_active boolean NOT NULL DEFAULT true,
    import_count integer NOT NULL DEFAULT 0 CHECK (import_count >= 0),
    last_imported_at timestamptz NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Exact duplicate guard among active questions of the same owner.
CREATE UNIQUE INDEX idx_reusable_questions_owner_active_hash
    ON public.reusable_questions (owner_id, normalized_hash)
    WHERE is_active = true;

-- Fast owner listing and summary counts.
CREATE INDEX idx_reusable_questions_owner_active_updated
    ON public.reusable_questions (owner_id, is_active, updated_at DESC, id DESC);

-- Partial B-tree index supporting rubric ON DELETE SET NULL without scanning the whole table.
CREATE INDEX idx_reusable_questions_rubric_id
    ON public.reusable_questions (rubric_id)
    WHERE rubric_id IS NOT NULL;

-- GIN indexes for tag filtering (@>) and lexical near-duplicate pre-filtering (&&).
CREATE INDEX idx_reusable_questions_tags_gin
    ON public.reusable_questions USING GIN (tags);

CREATE INDEX idx_reusable_questions_search_tokens_gin
    ON public.reusable_questions USING GIN (search_tokens);

COMMIT;
