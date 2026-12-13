-- Custom fields (spec §3.3) and saved filters (§4.4).

CREATE TABLE public.bank_field_definitions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    uuid REFERENCES public.users(id) ON DELETE CASCADE, -- NULL = system field (Admin)
    key         text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,31}$'),
    name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    type        text NOT NULL CHECK (type IN ('text','number','select','multi_select','date','boolean','url')),
    options     jsonb NOT NULL DEFAULT '[]',
    required    boolean NOT NULL DEFAULT false,
    archived_at timestamptz,
    position    integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bank_field_definitions_owner_key ON public.bank_field_definitions (owner_id, key) WHERE owner_id IS NOT NULL;
CREATE UNIQUE INDEX bank_field_definitions_system_key ON public.bank_field_definitions (key) WHERE owner_id IS NULL;

ALTER TABLE public.reusable_questions ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}';
CREATE INDEX idx_rq_custom_fields ON public.reusable_questions USING GIN (custom_fields jsonb_path_ops);

CREATE TABLE public.bank_saved_filters (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    filter     jsonb NOT NULL,
    sort       jsonb NOT NULL DEFAULT '[]',
    columns    jsonb NOT NULL DEFAULT '[]',
    is_starred boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_id, name)
);
