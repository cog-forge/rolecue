BEGIN;

-- Refine System Taxonomy to a clean, general 2-tier hierarchy (5 Domains -> 15 General Areas).
-- Specific technologies and cross-cutting concerns (e.g., #go, #spring-security, #frontend, #backend)
-- live in reusable_questions.tags[] so questions can belong to multiple facets cleanly.

-- 1. Ensure all 5 Level-1 Domains exist.
INSERT INTO public.question_topics (id, parent_id, owner_id, depth, slug, name, path) VALUES
('10000000-0000-4000-8000-000000000001', NULL, NULL, 1, 'software-engineering', 'Software Engineering', '/software-engineering'),
('10000000-0000-4000-8000-000000000002', NULL, NULL, 1, 'data-ai', 'Data & AI', '/data-ai'),
('10000000-0000-4000-8000-000000000003', NULL, NULL, 1, 'soft-skills', 'Soft Skills', '/soft-skills'),
('10000000-0000-4000-8000-000000000004', NULL, NULL, 1, 'cloud-devops', 'Cloud & DevOps', '/cloud-devops'),
('10000000-0000-4000-8000-000000000005', NULL, NULL, 1, 'qa', 'Quality Assurance', '/qa')
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    slug = EXCLUDED.slug,
    path = EXCLUDED.path;

-- 2. Ensure all 15 Level-2 General Areas exist.
INSERT INTO public.question_topics (id, parent_id, owner_id, depth, slug, name, path) VALUES
-- Software Engineering
('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', NULL, 2, 'backend', 'Backend', '/software-engineering/backend'),
('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', NULL, 2, 'frontend', 'Frontend', '/software-engineering/frontend'),
('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001', NULL, 2, 'full-stack', 'Full-stack', '/software-engineering/full-stack'),
('20000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000001', NULL, 2, 'mobile', 'Mobile', '/software-engineering/mobile'),
('20000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000001', NULL, 2, 'databases', 'Databases', '/software-engineering/databases'),
('20000000-0000-4000-8000-000000000014', '10000000-0000-4000-8000-000000000001', NULL, 2, 'system-design', 'System Design', '/software-engineering/system-design'),
('20000000-0000-4000-8000-000000000015', '10000000-0000-4000-8000-000000000001', NULL, 2, 'security-auth', 'Security & Auth', '/software-engineering/security-auth'),
-- Cloud & DevOps
('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004', NULL, 2, 'containers-infra', 'Containers & Infrastructure', '/cloud-devops/containers-infra'),
('20000000-0000-4000-8000-000000000016', '10000000-0000-4000-8000-000000000004', NULL, 2, 'cicd-deployment', 'CI/CD & Deployment', '/cloud-devops/cicd-deployment'),
('20000000-0000-4000-8000-000000000017', '10000000-0000-4000-8000-000000000004', NULL, 2, 'observability', 'Observability & Reliability', '/cloud-devops/observability'),
-- Data & AI
('20000000-0000-4000-8000-000000000018', '10000000-0000-4000-8000-000000000002', NULL, 2, 'data-engineering', 'Data Engineering', '/data-ai/data-engineering'),
('20000000-0000-4000-8000-000000000019', '10000000-0000-4000-8000-000000000002', NULL, 2, 'machine-learning', 'Machine Learning', '/data-ai/machine-learning'),
('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', NULL, 2, 'llm-ai-systems', 'LLM & AI Systems', '/data-ai/llm-ai-systems'),
-- Quality Assurance
('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000005', NULL, 2, 'testing-automation', 'Testing & Automation', '/qa/testing-automation'),
-- Soft Skills
('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000003', NULL, 2, 'communication-leadership', 'Communication & Leadership', '/soft-skills/communication-leadership')
ON CONFLICT (id) DO UPDATE SET
    parent_id = EXCLUDED.parent_id,
    name = EXCLUDED.name,
    slug = EXCLUDED.slug,
    path = EXCLUDED.path;

-- 3. Remap any existing reusable_questions pointing to old depth 3/4 system nodes onto the new clean Level-2 General Areas.
UPDATE public.reusable_questions rq
SET topic_id = CASE
    WHEN qt.path LIKE '/software-engineering/backend/databases%' THEN '20000000-0000-4000-8000-000000000013'::uuid
    WHEN qt.path LIKE '/software-engineering/backend/system-design%' THEN '20000000-0000-4000-8000-000000000014'::uuid
    WHEN qt.path LIKE '%spring-security%' THEN '20000000-0000-4000-8000-000000000015'::uuid
    WHEN qt.path LIKE '/software-engineering/backend%' THEN '20000000-0000-4000-8000-000000000001'::uuid
    WHEN qt.path LIKE '/software-engineering/frontend%' THEN '20000000-0000-4000-8000-000000000002'::uuid
    WHEN qt.path LIKE '/software-engineering/devops/containers%' THEN '20000000-0000-4000-8000-000000000003'::uuid
    WHEN qt.path LIKE '/software-engineering/devops%' THEN '20000000-0000-4000-8000-000000000017'::uuid
    WHEN qt.path LIKE '/software-engineering/qa%' THEN '20000000-0000-4000-8000-000000000004'::uuid
    WHEN qt.path LIKE '/data-ai%' THEN '20000000-0000-4000-8000-000000000005'::uuid
    WHEN qt.path LIKE '/behavioral%' THEN '20000000-0000-4000-8000-000000000006'::uuid
    ELSE rq.topic_id
END
FROM public.question_topics qt
WHERE rq.topic_id = qt.id AND qt.owner_id IS NULL AND qt.depth >= 3;

-- 4. Remove old hyper-specific system depth 3/4 nodes so the picker stays clean and general.
DELETE FROM public.question_topics
WHERE owner_id IS NULL AND depth >= 3;

COMMIT;
