-- Question Bank 2.0 demo data for every recruiter: probes, red flags, label colours and a saved filter. No custom fields are seeded.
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

-- Labels are created gray when a question is inserted. Spread them over the palette (by name, so a label has the same colour for every recruiter) so a long label list is easy to scan.
WITH names AS (
  SELECT lower(name) AS n, row_number() OVER (ORDER BY lower(name)) AS rn FROM (SELECT DISTINCT name FROM public.bank_labels) d
)
UPDATE public.bank_labels l
SET color = (ARRAY['blue','teal','green','orange','purple','pink','red','yellow','gray'])[1 + (names.rn - 1) % 9]
FROM names WHERE names.n = lower(l.name);
