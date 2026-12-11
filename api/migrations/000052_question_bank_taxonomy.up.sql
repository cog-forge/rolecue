BEGIN;

-- Hierarchical 4-tier taxonomy for the reusable Question Bank:
-- Depth 1: Domain -> Depth 2: Track -> Depth 3: Technology -> Depth 4: Subtopic.
-- owner_id IS NULL marks canonical System taxonomy nodes visible to every Recruiter;
-- owner_id IS NOT NULL marks Recruiter-scoped custom Subtopic nodes.
CREATE TABLE public.question_topics (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id uuid NULL REFERENCES public.question_topics(id) ON DELETE SET NULL,
    owner_id uuid NULL REFERENCES public.users(id) ON DELETE CASCADE,
    depth smallint NOT NULL CHECK (depth BETWEEN 1 AND 4),
    slug text NOT NULL CHECK (char_length(slug) BETWEEN 1 AND 80),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    path text NOT NULL CHECK (char_length(path) BETWEEN 2 AND 400),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_question_topics_system_path
    ON public.question_topics (path)
    WHERE owner_id IS NULL;

CREATE UNIQUE INDEX idx_question_topics_owner_path
    ON public.question_topics (owner_id, path)
    WHERE owner_id IS NOT NULL;

CREATE INDEX idx_question_topics_path_prefix
    ON public.question_topics (path text_pattern_ops);

CREATE INDEX idx_question_topics_parent
    ON public.question_topics (parent_id)
    WHERE parent_id IS NOT NULL;

ALTER TABLE public.reusable_questions
    ADD COLUMN IF NOT EXISTS topic_id uuid NULL REFERENCES public.question_topics(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reusable_questions_owner_topic
    ON public.reusable_questions (owner_id, topic_id)
    WHERE is_active = true;

-- Seed canonical System Taxonomy (Levels 1-4) with deterministic UUIDs.
-- Level 1: Domains
INSERT INTO public.question_topics (id, parent_id, owner_id, depth, slug, name, path) VALUES
('10000000-0000-4000-8000-000000000001', NULL, NULL, 1, 'software-engineering', 'Software Engineering', '/software-engineering'),
('10000000-0000-4000-8000-000000000002', NULL, NULL, 1, 'data-ai', 'Data & AI', '/data-ai'),
('10000000-0000-4000-8000-000000000003', NULL, NULL, 1, 'behavioral', 'Behavioral & Leadership', '/behavioral')
ON CONFLICT DO NOTHING;

-- Level 2: Tracks
INSERT INTO public.question_topics (id, parent_id, owner_id, depth, slug, name, path) VALUES
('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', NULL, 2, 'backend', 'Backend', '/software-engineering/backend'),
('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', NULL, 2, 'frontend', 'Frontend', '/software-engineering/frontend'),
('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', NULL, 2, 'devops', 'DevOps & Cloud', '/software-engineering/devops'),
('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', NULL, 2, 'qa', 'QA & Testing', '/software-engineering/qa'),
('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', NULL, 2, 'ai-llm', 'AI & LLM Engineering', '/data-ai/ai-llm'),
('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000003', NULL, 2, 'collaboration', 'Communication & Ownership', '/behavioral/collaboration')
ON CONFLICT DO NOTHING;

-- Level 3: Technologies / Core Skills
INSERT INTO public.question_topics (id, parent_id, owner_id, depth, slug, name, path) VALUES
('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', NULL, 3, 'go', 'Go', '/software-engineering/backend/go'),
('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', NULL, 3, 'java-spring', 'Java & Spring Boot', '/software-engineering/backend/java-spring'),
('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', NULL, 3, 'nodejs', 'Node.js & TypeScript', '/software-engineering/backend/nodejs'),
('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', NULL, 3, 'databases', 'Databases & SQL', '/software-engineering/backend/databases'),
('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', NULL, 3, 'system-design', 'System Design & APIs', '/software-engineering/backend/system-design'),
('30000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', NULL, 3, 'react', 'React & Next.js', '/software-engineering/frontend/react'),
('30000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000002', NULL, 3, 'typescript', 'TypeScript & JavaScript', '/software-engineering/frontend/typescript'),
('30000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000002', NULL, 3, 'accessibility-ui', 'CSS & Accessibility', '/software-engineering/frontend/accessibility-ui'),
('30000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000003', NULL, 3, 'containers', 'Docker & Kubernetes', '/software-engineering/devops/containers'),
('30000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000003', NULL, 3, 'cloud-ops', 'Cloud & Reliability', '/software-engineering/devops/cloud-ops'),
('30000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000004', NULL, 3, 'test-automation', 'Test Automation', '/software-engineering/qa/test-automation'),
('30000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000005', NULL, 3, 'llm-systems', 'LLM & Prompt Engineering', '/data-ai/ai-llm/llm-systems'),
('30000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000006', NULL, 3, 'engineering-process', 'Delivery & Collaboration', '/behavioral/collaboration/engineering-process')
ON CONFLICT DO NOTHING;

-- Level 4: Subtopics
INSERT INTO public.question_topics (id, parent_id, owner_id, depth, slug, name, path) VALUES
('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', NULL, 4, 'concurrency', 'Concurrency & Goroutines', '/software-engineering/backend/go/concurrency'),
('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', NULL, 4, 'gin-http', 'Gin & HTTP Middleware', '/software-engineering/backend/go/gin-http'),
('40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', NULL, 4, 'memory-gc', 'Memory & Garbage Collection', '/software-engineering/backend/go/memory-gc'),
('40000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000002', NULL, 4, 'spring-security', 'Spring Security & Auth', '/software-engineering/backend/java-spring/spring-security'),
('40000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000002', NULL, 4, 'jpa-hibernate', 'JPA & Hibernate', '/software-engineering/backend/java-spring/jpa-hibernate'),
('40000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000002', NULL, 4, 'jvm-core', 'JVM & Core Java', '/software-engineering/backend/java-spring/jvm-core'),
('40000000-0000-4000-8000-000000000007', '30000000-0000-4000-8000-000000000004', NULL, 4, 'sql-indexing', 'SQL & Indexing', '/software-engineering/backend/databases/sql-indexing'),
('40000000-0000-4000-8000-000000000008', '30000000-0000-4000-8000-000000000004', NULL, 4, 'transactions', 'Transactions & Isolation', '/software-engineering/backend/databases/transactions'),
('40000000-0000-4000-8000-000000000009', '30000000-0000-4000-8000-000000000005', NULL, 4, 'rate-limiting-caching', 'Rate Limiting & Caching', '/software-engineering/backend/system-design/rate-limiting-caching'),
('40000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000005', NULL, 4, 'api-design', 'REST & Distributed APIs', '/software-engineering/backend/system-design/api-design'),
('40000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000006', NULL, 4, 'hooks-state', 'Hooks & State Management', '/software-engineering/frontend/react/hooks-state'),
('40000000-0000-4000-8000-000000000012', '30000000-0000-4000-8000-000000000006', NULL, 4, 'testing-forms', 'React Testing & Forms', '/software-engineering/frontend/react/testing-forms'),
('40000000-0000-4000-8000-000000000013', '30000000-0000-4000-8000-000000000007', NULL, 4, 'types-generics', 'Types & Generics', '/software-engineering/frontend/typescript/types-generics'),
('40000000-0000-4000-8000-000000000014', '30000000-0000-4000-8000-000000000008', NULL, 4, 'wcag-aria', 'WCAG & Modal Accessibility', '/software-engineering/frontend/accessibility-ui/wcag-aria'),
('40000000-0000-4000-8000-000000000015', '30000000-0000-4000-8000-000000000009', NULL, 4, 'docker-builds', 'Docker & Multi-stage Builds', '/software-engineering/devops/containers/docker-builds'),
('40000000-0000-4000-8000-000000000016', '30000000-0000-4000-8000-000000000010', NULL, 4, 'rollouts', 'Phased Rollouts & Observability', '/software-engineering/devops/cloud-ops/rollouts'),
('40000000-0000-4000-8000-000000000017', '30000000-0000-4000-8000-000000000012', NULL, 4, 'prompt-safety', 'Prompt Safety & Guardrails', '/data-ai/ai-llm/llm-systems/prompt-safety')
ON CONFLICT DO NOTHING;

-- Best-effort backfill of existing reusable_questions into canonical topics based on their tags.
UPDATE public.reusable_questions
SET topic_id = CASE
    WHEN tags && ARRAY['sql', 'indexing', 'postgres', 'postgresql', 'database'] THEN '40000000-0000-4000-8000-000000000007'::uuid
    WHEN tags && ARRAY['golang', 'go', 'goroutine', 'gin'] THEN '30000000-0000-4000-8000-000000000001'::uuid
    WHEN tags && ARRAY['java', 'spring', 'spring-boot', 'spring-security'] THEN '30000000-0000-4000-8000-000000000002'::uuid
    WHEN tags && ARRAY['accessibility', 'a11y', 'aria'] THEN '40000000-0000-4000-8000-000000000014'::uuid
    WHEN tags && ARRAY['typescript'] THEN '40000000-0000-4000-8000-000000000013'::uuid
    WHEN tags && ARRAY['react', 'nextjs', 'frontend'] THEN '30000000-0000-4000-8000-000000000006'::uuid
    WHEN tags && ARRAY['docker', 'kubernetes', 'k8s'] THEN '40000000-0000-4000-8000-000000000015'::uuid
    WHEN tags && ARRAY['ai', 'llm', 'prompt'] THEN '40000000-0000-4000-8000-000000000017'::uuid
    WHEN tags && ARRAY['backend', 'security', 'rate-limiting'] THEN '40000000-0000-4000-8000-000000000009'::uuid
    ELSE topic_id
END
WHERE topic_id IS NULL;

COMMIT;
