-- Add orthogonal Question Type axis to reusable_questions (6 controlled assessment styles).
ALTER TABLE reusable_questions
    ADD COLUMN IF NOT EXISTS question_type TEXT;

ALTER TABLE reusable_questions
    DROP CONSTRAINT IF EXISTS reusable_questions_question_type_check;

ALTER TABLE reusable_questions
    ADD CONSTRAINT reusable_questions_question_type_check
    CHECK (
        question_type IS NULL OR question_type IN (
            'conceptual',
            'practical',
            'debugging',
            'problem_solving',
            'system_design',
            'behavioral'
        )
    );

CREATE INDEX IF NOT EXISTS idx_reusable_questions_owner_type
    ON reusable_questions (owner_id, question_type)
    WHERE is_active = true AND question_type IS NOT NULL;

-- Backfill existing active questions with deterministic keyword heuristics so filters work immediately.
UPDATE reusable_questions
SET question_type = CASE
    WHEN content ~* '(debug|troubleshoot|incident|outage|rollback|roll back|intermittent|latency|slow query|memory leak|deadlock|production issue|root cause|bottleneck|diagnos|crash|failing|fix a bug)'
        THEN 'debugging'
    WHEN content ~* '(design a |architect|scalab|high availability|distributed|microservice|system design|trade-off|tradeoff|load balanc|sharding|replication|event-driven|throughput)'
        THEN 'system_design'
    WHEN content ~* '(tell me about a time|describe a situation|disagree|conflict|teammate|stakeholder|mentor|leadership|feedback|deadline|mistake you made|collaborat)'
        THEN 'behavioral'
    WHEN content ~* '(algorithm|complexity|big-o|big o|data structure|optimize|rate limit|edge case|prove|logic|puzzle|time complexity|space complexity|reconsider your initial approach)'
        THEN 'problem_solving'
    WHEN content ~* '(how would you implement|how do you configure|walk through|in practice|hands-on|write a |build a |deploy|migrate|ci/cd|pipeline|testing strategy|unit test|integration test|middleware|endpoint)'
        THEN 'practical'
    ELSE 'conceptual'
END
WHERE question_type IS NULL;
