-- KAN-416: candidate reverse questions at the end of a session, answered in recruitment from the Recruiter's
-- own documents through hybrid retrieval (pgvector + full-text). spec/SPEC-KAN-416-reverse-questions.md.

CREATE EXTENSION IF NOT EXISTS vector;

-- The Recruiter's document library. A document is approved for interviews when the Recruiter moves it from
-- review to active; nobody else reviews it. At most 50 non-deleted documents per Recruiter (service rule).
CREATE TABLE public.recruiter_documents (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recruiter_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title                 text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    file_name             text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
    mime_type             text NOT NULL,
    size_bytes            bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    object_key            text NOT NULL,
    status                text NOT NULL DEFAULT 'processing'
                          CHECK (status IN ('processing', 'review', 'active', 'failed')),
    failure_reason        text,
    replaces_id           uuid REFERENCES public.recruiter_documents(id) ON DELETE SET NULL,
    processing_started_at timestamptz,
    created_at            timestamptz NOT NULL DEFAULT statement_timestamp(),
    updated_at            timestamptz NOT NULL DEFAULT statement_timestamp(),
    deleted_at            timestamptz,
    CONSTRAINT recruiter_documents_failure_check CHECK ((status = 'failed') = (failure_reason IS NOT NULL))
);

CREATE INDEX recruiter_documents_recruiter_idx ON public.recruiter_documents (recruiter_id) WHERE deleted_at IS NULL;
CREATE INDEX recruiter_documents_processing_idx ON public.recruiter_documents (created_at)
    WHERE status = 'processing' AND deleted_at IS NULL;

-- Passages of a processed document: the text the interviewer may answer from, its embedding and a full-text
-- column. The embedded text also carries the document title and the section heading; content is the passage.
CREATE TABLE public.recruiter_document_passages (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     uuid NOT NULL REFERENCES public.recruiter_documents(id) ON DELETE CASCADE,
    ordinal         integer NOT NULL CHECK (ordinal >= 1),
    section_title   text NOT NULL DEFAULT '',
    content         text NOT NULL CHECK (char_length(content) >= 1),
    embedding       vector(1536) NOT NULL,
    embedding_model text NOT NULL,
    search_tsv      tsvector GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(section_title, '') || ' ' || content)
    ) STORED,
    created_at      timestamptz NOT NULL DEFAULT statement_timestamp(),
    CONSTRAINT recruiter_document_passages_ordinal_key UNIQUE (document_id, ordinal)
);

CREATE INDEX recruiter_document_passages_tsv_idx ON public.recruiter_document_passages USING GIN (search_tsv);

-- The documents a job posting answers from. Chosen explicitly: a new document is never attached by default.
CREATE TABLE public.job_posting_documents (
    job_posting_id uuid NOT NULL REFERENCES public.job_postings(id) ON DELETE CASCADE,
    document_id    uuid NOT NULL REFERENCES public.recruiter_documents(id) ON DELETE CASCADE,
    created_at     timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (job_posting_id, document_id)
);

CREATE INDEX job_posting_documents_document_idx ON public.job_posting_documents (document_id);

-- When the reverse-question invite was frozen. NULL means the session never had the phase.
ALTER TABLE public.interviews ADD COLUMN reverse_invited_at timestamptz;

-- One reverse question and the reply it got. Never graded: evaluation never reads this table.
CREATE TABLE public.interview_reverse_exchanges (
    interview_id uuid NOT NULL REFERENCES public.interviews(id) ON DELETE CASCADE,
    seq          integer NOT NULL CHECK (seq >= 1),
    question     text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 500),
    reply        text,
    reply_source text CHECK (reply_source IN ('grounded', 'general', 'fixed')),
    fixed_reason text CHECK (fixed_reason IN ('redirect', 'low_relevance', 'not_answerable', 'invalid_output',
                                              'provider_error', 'budget')),
    citations    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(citations) = 'array'),
    created_at   timestamptz NOT NULL DEFAULT statement_timestamp(),
    replied_at   timestamptz,
    PRIMARY KEY (interview_id, seq),
    CONSTRAINT interview_reverse_exchanges_reply_check CHECK (
        (reply IS NULL) = (replied_at IS NULL)
        AND (reply IS NULL) = (reply_source IS NULL)
        AND (fixed_reason IS NULL OR reply_source = 'fixed')
        AND (reply_source IS DISTINCT FROM 'fixed' OR fixed_reason IS NOT NULL)
    )
);

-- List price of the embedding model (Azure OpenAI text-embedding-3-small, USD 0.02 per million input tokens).
INSERT INTO public.ai_price_rates (provider, model, meter, unit_size, usd, effective_from)
SELECT 'azure_foundry', 'text-embedding-3-small', 'input_tokens', 1000000, 0.02, TIMESTAMPTZ '2026-01-01 00:00:00+00'
WHERE NOT EXISTS (
    SELECT 1 FROM public.ai_price_rates
    WHERE provider = 'azure_foundry' AND model = 'text-embedding-3-small' AND meter = 'input_tokens'
);
