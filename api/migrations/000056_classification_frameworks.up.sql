-- Pluggable RAG Classification Frameworks (e.g., Bloom's Taxonomy, Webb's DOK, Custom Rubrics).
CREATE TABLE IF NOT EXISTS public.classification_frameworks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    UUID NULL REFERENCES public.users(id) ON DELETE CASCADE,
    slug        TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    source_url  TEXT NOT NULL DEFAULT '',
    raw_content TEXT NOT NULL DEFAULT '',
    is_default  BOOLEAN NOT NULL DEFAULT false,
    is_active   BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_classification_frameworks_system_slug
    ON public.classification_frameworks (slug)
    WHERE owner_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_classification_frameworks_owner_slug
    ON public.classification_frameworks (owner_id, slug)
    WHERE owner_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.classification_framework_chunks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id    UUID NOT NULL REFERENCES public.classification_frameworks(id) ON DELETE CASCADE,
    chunk_index     INT NOT NULL,
    section_title   TEXT NOT NULL DEFAULT '',
    content         TEXT NOT NULL,
    difficulty_hint TEXT NULL CHECK (difficulty_hint IS NULL OR difficulty_hint IN ('easy', 'medium', 'hard')),
    keywords        TEXT[] NOT NULL DEFAULT '{}',
    search_tsv      TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(section_title, '') || ' ' || content)
    ) STORED,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classification_framework_chunks_fw
    ON public.classification_framework_chunks (framework_id, chunk_index);

CREATE INDEX IF NOT EXISTS idx_classification_framework_chunks_tsv
    ON public.classification_framework_chunks USING GIN (search_tsv);

-- Seed 1: Bloom's Taxonomy (Revised, University of Arkansas TIPS) — System Default.
INSERT INTO public.classification_frameworks (id, owner_id, slug, name, description, source_url, raw_content, is_default, is_active)
VALUES (
    '00000000-0000-4000-9000-000000000001',
    NULL,
    'blooms-taxonomy',
    'Bloom''s Taxonomy (Revised)',
    'Academic 6-level cognitive hierarchy (Bloom 1956; Revised 2001): Remember = Easy, Understand & Apply = Medium, Analyze / Evaluate / Create = Hard.',
    'https://tips.uark.edu/using-blooms-taxonomy/',
    E'## Difficulty Mapping Rules\n- Easy = Remember (retrieving, recognizing, and recalling factual definitions or concepts).\n- Medium = Understand (explaining, summarizing, interpreting) or Apply (implementing, configuring, solving standard procedures).\n- Hard = Analyze (breaking down systems, diagnosing root causes), Evaluate (judging architectural trade-offs, defending decisions), or Create (designing new systems or original solutions).\n\n## Easy — Remember\nRetrieving, recognizing, and recalling relevant knowledge from long-term memory. Key verbs: list, recite, outline, define, name, match, quote, recall, identify, label, recognize, what is.\n\n## Medium — Understand\nConstructing meaning through interpreting, exemplifying, classifying, summarizing, inferring, comparing, and explaining. Key verbs: describe, explain, paraphrase, restate, summarize, contrast, interpret, discuss, why is, give examples.\n\n## Medium — Apply\nCarrying out or using a procedure for executing or implementing in practical scenarios. Key verbs: calculate, predict, apply, solve, illustrate, use, demonstrate, model, perform, implement, configure, deploy.\n\n## Hard — Analyze\nBreaking material into constituent parts and determining how parts relate to an overall structure or root cause. Key verbs: analyze, break down, differentiate, diagnose, troubleshoot, investigate, criticize, root cause, bottleneck, incident, memory leak, deadlock.\n\n## Hard — Evaluate\nMaking judgments based on criteria and standards through checking, critiquing, and weighing trade-offs. Key verbs: evaluate, choose, defend, judge, compare trade-offs, argue, justify, critique, select, reconsider.\n\n## Hard — Create\nPutting elements together to form a coherent or functional whole; designing new architectures or original patterns. Key verbs: design, architect, formulate, build from scratch, invent, create, compose, generate, derive, develop.',
    true,
    true
) ON CONFLICT DO NOTHING;

INSERT INTO public.classification_framework_chunks (framework_id, chunk_index, section_title, content, difficulty_hint, keywords)
VALUES
    ('00000000-0000-4000-9000-000000000001', 0, 'Difficulty Mapping Rules',
     'Easy = Remember (factual recall & definitions). Medium = Understand (explaining concepts) or Apply (implementing standard procedures). Hard = Analyze (root-cause diagnosis), Evaluate (comparing trade-offs & critiquing), or Create (designing new architectures).',
     NULL, ARRAY['remember','understand','apply','analyze','evaluate','create']),
    ('00000000-0000-4000-9000-000000000001', 1, 'Easy — Remember',
     'Retrieving, recognizing, and recalling relevant knowledge from long-term memory. Key verbs: list, recite, outline, define, name, match, quote, recall, identify, label, recognize, what is.',
     'easy', ARRAY['list','recite','outline','define','name','match','quote','recall','identify','label','recognize','what is']),
    ('00000000-0000-4000-9000-000000000001', 2, 'Medium — Understand',
     'Constructing meaning from concepts through interpreting, exemplifying, summarizing, comparing, and explaining. Key verbs: describe, explain, paraphrase, restate, summarize, contrast, interpret, discuss, why is, why are.',
     'medium', ARRAY['describe','explain','paraphrase','restate','summarize','contrast','interpret','discuss','why is','why are','compare']),
    ('00000000-0000-4000-9000-000000000001', 3, 'Medium — Apply',
     'Carrying out or using a procedure for executing or implementing in real-world tasks. Key verbs: calculate, predict, apply, solve, illustrate, use, demonstrate, model, perform, implement, configure, deploy, migrate, walk through.',
     'medium', ARRAY['calculate','predict','apply','solve','illustrate','demonstrate','implement','configure','deploy','migrate','walk through','how would you','how do you']),
    ('00000000-0000-4000-9000-000000000001', 4, 'Hard — Analyze',
     'Breaking systems or material into constituent parts, diagnosing root causes, and determining how components interact. Key verbs: analyze, break down, differentiate, diagnose, troubleshoot, investigate, root cause, bottleneck, incident, outage, memory leak, deadlock.',
     'hard', ARRAY['analyze','analyse','break down','differentiate','diagnose','troubleshoot','investigate','root cause','bottleneck','incident','outage','memory leak','deadlock']),
    ('00000000-0000-4000-9000-000000000001', 5, 'Hard — Evaluate',
     'Making judgments based on engineering criteria and standards through checking, critiquing, and weighing architectural trade-offs. Key verbs: evaluate, defend, judge, argue, justify, critique, trade-off, tradeoff, reconsider your initial approach.',
     'hard', ARRAY['evaluate','defend','judge','argue','justify','critique','criticize','trade-off','tradeoff','reconsider your initial approach']),
    ('00000000-0000-4000-9000-000000000001', 6, 'Hard — Create',
     'Putting elements together to form a coherent or functional whole; designing new architectures, distributed systems, or original algorithms. Key verbs: design, architect, formulate, build from scratch, invent, create, compose, generate, derive.',
     'hard', ARRAY['design ','architect','formulate','invent','compose','build from scratch','system design','high availability','distributed'])
ON CONFLICT DO NOTHING;

-- Seed 2: Webb's Depth of Knowledge (DOK) — Alternative System Framework.
INSERT INTO public.classification_frameworks (id, owner_id, slug, name, description, source_url, raw_content, is_default, is_active)
VALUES (
    '00000000-0000-4000-9000-000000000002',
    NULL,
    'webbs-dok',
    'Webb''s Depth of Knowledge (DOK)',
    '4-level cognitive rigor framework focusing on task complexity: DOK 1 Recall = Easy, DOK 2 Skill/Concept = Medium, DOK 3–4 Strategic & Extended Thinking = Hard.',
    'https://www.edutopia.org/article/webbs-depth-knowledge-increase-rigor-classroom/',
    E'## Difficulty Mapping Rules\n- Easy = DOK 1 (Recall & Reproduction of facts, syntax, or simple definitions).\n- Medium = DOK 2 (Basic Application of Skills & Concepts — multi-step procedures, explaining relationships).\n- Hard = DOK 3 (Strategic Thinking — reasoning, diagnosing non-trivial problems, justifying choices) or DOK 4 (Extended Thinking — end-to-end system architecture, cross-domain synthesis).\n\n## Easy — DOK 1: Recall & Reproduction\nRecall of a fact, term, property, or simple routine procedure. Key signals: define, list, identify, recall, state, recognize, what is.\n\n## Medium — DOK 2: Skills & Concepts\nEngagement of mental processing beyond habitual response: classifying, organizing, estimating, implementing a standard pattern, or explaining cause-and-effect. Key signals: explain, summarize, implement, configure, compare, apply, demonstrate, test.\n\n## Hard — DOK 3 & 4: Strategic & Extended Thinking\nComplex reasoning, planning, using evidence, diagnosing production failures, evaluating competing trade-offs, or architecting scalable systems across multiple domains. Key signals: investigate, diagnose, troubleshoot, critique, justify, trade-off, design, architect, scale, distributed.',
    false,
    true
) ON CONFLICT DO NOTHING;

INSERT INTO public.classification_framework_chunks (framework_id, chunk_index, section_title, content, difficulty_hint, keywords)
VALUES
    ('00000000-0000-4000-9000-000000000002', 0, 'Difficulty Mapping Rules',
     'Easy = DOK 1 (Recall & Reproduction). Medium = DOK 2 (Skills & Concepts — multi-step procedures and explaining relationships). Hard = DOK 3 (Strategic Thinking — complex reasoning & diagnosis) or DOK 4 (Extended Thinking — cross-domain architecture & synthesis).',
     NULL, ARRAY['dok 1','dok 2','dok 3','dok 4','recall','strategic','extended']),
    ('00000000-0000-4000-9000-000000000002', 1, 'Easy — DOK 1: Recall & Reproduction',
     'Recall of a fact, term, property, syntax, or single-step routine procedure. Key signals: define, list, identify, recall, state, recognize, what is.',
     'easy', ARRAY['define','list','identify','recall','state','recognize','what is']),
    ('00000000-0000-4000-9000-000000000002', 2, 'Medium — DOK 2: Skills & Concepts',
     'Mental processing beyond recall: classifying, organizing, implementing standard patterns, configuring tools, or explaining cause-and-effect. Key signals: explain, summarize, implement, configure, compare, apply, demonstrate, how do you, why is.',
     'medium', ARRAY['explain','summarize','implement','configure','compare','apply','demonstrate','how do you','how would you','why is']),
    ('00000000-0000-4000-9000-000000000002', 3, 'Hard — DOK 3 & 4: Strategic & Extended Thinking',
     'Complex reasoning, diagnosing production failures, justifying trade-offs with evidence, or designing distributed systems across multiple domains. Key signals: investigate, diagnose, troubleshoot, critique, justify, trade-off, design, architect, scale, distributed, incident, bottleneck.',
     'hard', ARRAY['investigate','diagnose','troubleshoot','critique','justify','trade-off','tradeoff','design ','architect','scale','distributed','incident','bottleneck'])
ON CONFLICT DO NOTHING;
