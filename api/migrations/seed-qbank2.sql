-- Question Bank 2.0 demo data for every recruiter: probes, red flags and a saved filter. No custom fields are seeded.
-- Give a few of each recruiter's first questions probes and red flags.
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY owner_id ORDER BY number) AS rn FROM public.reusable_questions WHERE is_active
)
UPDATE public.reusable_questions rq
SET follow_up_probes = CASE WHEN r.rn % 4 = 0 THEN ARRAY['Ask for a concrete example from their last project','Ask what they would do differently'] ELSE rq.follow_up_probes END,
    red_flags = CASE WHEN r.rn % 4 = 0 THEN ARRAY['Only repeats definitions','Cannot name a trade-off'] ELSE rq.red_flags END,
    answer_time_seconds = CASE WHEN r.rn % 4 = 0 THEN 180 ELSE rq.answer_time_seconds END
FROM ranked r WHERE r.id = rq.id AND r.rn <= 24 AND rq.follow_up_probes = '{}';

INSERT INTO public.bank_saved_filters (owner_id, name, filter, is_starred)
SELECT u.id, 'Ready and hard', '{"and":[{"field":"status","op":"in","values":["ready"]},{"field":"difficulty","op":"in","values":["hard"]}]}'::jsonb, true
FROM public.users u WHERE u.role = 'recruiter'
ON CONFLICT DO NOTHING;
