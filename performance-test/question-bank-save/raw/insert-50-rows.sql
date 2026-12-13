\timing on
BEGIN;
INSERT INTO public.reusable_questions (owner_id, content, normalized_hash, search_tokens, tags)
SELECT 'aaaaaaaa-0000-0000-0000-000000000001', 'bench question '||g, encode(sha256(('benchnew'||g)::bytea),'hex'), ARRAY['bn'||g,'x1','x2','x3'], '{}'
FROM generate_series(1,50) g;
SELECT count(*) FROM public.reusable_question_sign_queue;
ROLLBACK;
