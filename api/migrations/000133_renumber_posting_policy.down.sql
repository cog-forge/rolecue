-- Gives the rules their version 1.0 numbers back: JP-10 to JP-14 become JP-11 to JP-15, "JP-10 (v1.0)" is JP-10.
BEGIN;

CREATE FUNCTION pg_temp.renumber(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT replace(regexp_replace(replace(replace(replace(replace(value,
        'JP-14', 'JP-15'), 'JP-13', 'JP-14'), 'JP-12', 'JP-13'), 'JP-11', 'JP-12'),
        'JP-10(?!\d| \(v1\.0\))', 'JP-11', 'g'), 'JP-10 (v1.0)', 'JP-10')
$$;

CREATE FUNCTION pg_temp.renumber(ids text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT COALESCE(array_agg(pg_temp.renumber(id) ORDER BY position), '{}')
    FROM unnest(ids) WITH ORDINALITY AS cited(id, position)
$$;

ALTER TABLE public.job_postings DISABLE TRIGGER trg_job_postings_updated_at;

UPDATE public.job_postings
SET reject_rule_ids = pg_temp.renumber(reject_rule_ids),
    reject_reason = pg_temp.renumber(reject_reason),
    last_reject_reason = pg_temp.renumber(last_reject_reason)
WHERE concat_ws(' ', reject_rule_ids::text, reject_reason, last_reject_reason) ~ 'JP-1[0-4]';

ALTER TABLE public.job_postings ENABLE TRIGGER trg_job_postings_updated_at;

UPDATE public.posting_moderation_decisions
SET rule_ids = pg_temp.renumber(rule_ids),
    reason = pg_temp.renumber(reason)
WHERE concat_ws(' ', rule_ids::text, reason) ~ 'JP-1[0-4]';

UPDATE public.posting_ai_reviews
SET result = pg_temp.renumber(result::text)::jsonb
WHERE result::text ~ 'JP-1[0-4]';

DROP FUNCTION pg_temp.renumber(text[]);
DROP FUNCTION pg_temp.renumber(text);

COMMIT;
