\timing on
SET jit = off;
CREATE TEMP TABLE items AS
WITH exact_dup AS (SELECT row_number() OVER () - 1 AS idx, search_tokens AS tokens FROM (SELECT search_tokens FROM public.reusable_questions WHERE number % 99991 = 7 LIMIT 10) s),
near_dup AS (SELECT 10 + row_number() OVER () - 1 AS idx, search_tokens[2:] AS tokens FROM (SELECT search_tokens FROM public.reusable_questions WHERE number % 77777 = 5 LIMIT 10) s),
fresh AS (SELECT 20 + g AS idx, ARRAY(SELECT DISTINCT 'w' || floor(3000 * power(random(), 3))::int FROM generate_series(1, 10) ORDER BY 1) AS tokens FROM generate_series(0, 29) g)
SELECT idx::int, tokens::text[] FROM exact_dup UNION ALL SELECT idx::int, tokens::text[] FROM near_dup UNION ALL SELECT idx::int, tokens::text[] FROM fresh;
SELECT count(*) AS items FROM items;

\echo === A. batched exact (hash) ===
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT id FROM public.reusable_questions rq
WHERE rq.owner_id = 'aaaaaaaa-0000-0000-0000-000000000001' AND rq.is_active
  AND rq.normalized_hash = ANY (SELECT md5((number)::text) || md5(number::text || 'x') FROM public.reusable_questions WHERE number % 99991 = 7 LIMIT 50);

\echo === B. batched lexical: current LATERAL top-25 by shared tokens ===
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT i.idx, c.id FROM items i
CROSS JOIN LATERAL (
  SELECT rq.id FROM public.reusable_questions rq
  WHERE rq.owner_id = 'aaaaaaaa-0000-0000-0000-000000000001' AND rq.is_active AND rq.search_tokens && i.tokens
  ORDER BY (SELECT count(*) FROM unnest(rq.search_tokens) AS u WHERE u = ANY (i.tokens)) DESC, rq.updated_at DESC, rq.id DESC
  LIMIT 25
) c;
