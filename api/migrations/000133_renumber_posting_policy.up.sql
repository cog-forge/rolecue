-- Version 1.1 of the Job Posting Policy drops JP-10 (contact details) and closes the gap: JP-11 to JP-15 are now
-- JP-10 to JP-14. Stored rejections and AI reviews are renumbered with it, so each keeps pointing at the rule it
-- was about. The dropped rule stays readable as "JP-10 (v1.0)", which no rule has. policy_version is not changed:
-- it says which text the Administrator judged by.
BEGIN;

CREATE FUNCTION pg_temp.renumber(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT replace(replace(replace(replace(replace(
        regexp_replace(value, 'JP-10(?!\d)', 'JP-10 (v1.0)', 'g'),
        'JP-11', 'JP-10'), 'JP-12', 'JP-11'), 'JP-13', 'JP-12'), 'JP-14', 'JP-13'), 'JP-15', 'JP-14')
$$;

CREATE FUNCTION pg_temp.renumber(ids text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT COALESCE(array_agg(pg_temp.renumber(id) ORDER BY position), '{}')
    FROM unnest(ids) WITH ORDINALITY AS cited(id, position)
$$;

-- Not an edit of the posting: updated_at stays.
ALTER TABLE public.job_postings DISABLE TRIGGER trg_job_postings_updated_at;

UPDATE public.job_postings
SET reject_rule_ids = pg_temp.renumber(reject_rule_ids),
    reject_reason = pg_temp.renumber(reject_reason),
    last_reject_reason = pg_temp.renumber(last_reject_reason)
WHERE concat_ws(' ', reject_rule_ids::text, reject_reason, last_reject_reason) ~ 'JP-1[0-5]';

ALTER TABLE public.job_postings ENABLE TRIGGER trg_job_postings_updated_at;

UPDATE public.posting_moderation_decisions
SET rule_ids = pg_temp.renumber(rule_ids),
    reason = pg_temp.renumber(reason)
WHERE concat_ws(' ', rule_ids::text, reason) ~ 'JP-1[0-5]';

UPDATE public.posting_ai_reviews
SET result = pg_temp.renumber(result::text)::jsonb
WHERE result::text ~ 'JP-1[0-5]';

DROP FUNCTION pg_temp.renumber(text[]);
DROP FUNCTION pg_temp.renumber(text);

COMMIT;
