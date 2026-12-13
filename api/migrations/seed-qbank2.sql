-- Question Bank 2.0 demo data for every recruiter: two custom fields, tagged questions and two saved filters.
INSERT INTO public.bank_field_definitions (owner_id, key, name, type, options, position)
SELECT u.id, 'round', 'Interview round', 'select', '["Phone screen","Technical","Onsite"]'::jsonb, 1
FROM public.users u WHERE u.role = 'recruiter'
ON CONFLICT DO NOTHING;
INSERT INTO public.bank_field_definitions (owner_id, key, name, type, options, position)
SELECT u.id, 'interviewer', 'Preferred interviewer', 'text', '[]'::jsonb, 2
FROM public.users u WHERE u.role = 'recruiter'
ON CONFLICT DO NOTHING;

-- Spread the three rounds over each recruiter's first questions and give a few of them probes and red flags.
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY owner_id ORDER BY number) AS rn FROM public.reusable_questions WHERE is_active
)
UPDATE public.reusable_questions rq
SET custom_fields = jsonb_build_object('round', (ARRAY['Phone screen','Technical','Onsite'])[1 + (r.rn % 3)::int]),
    follow_up_probes = CASE WHEN r.rn % 4 = 0 THEN ARRAY['Ask for a concrete example from their last project','Ask what they would do differently'] ELSE rq.follow_up_probes END,
    red_flags = CASE WHEN r.rn % 4 = 0 THEN ARRAY['Only repeats definitions','Cannot name a trade-off'] ELSE rq.red_flags END,
    answer_time_seconds = CASE WHEN r.rn % 4 = 0 THEN 180 ELSE rq.answer_time_seconds END
FROM ranked r WHERE r.id = rq.id AND r.rn <= 24 AND rq.custom_fields = '{}'::jsonb;

INSERT INTO public.bank_saved_filters (owner_id, name, filter, is_starred)
SELECT u.id, 'Ready and hard', '{"and":[{"field":"status","op":"in","values":["ready"]},{"field":"difficulty","op":"in","values":["hard"]}]}'::jsonb, true
FROM public.users u WHERE u.role = 'recruiter'
ON CONFLICT DO NOTHING;
INSERT INTO public.bank_saved_filters (owner_id, name, filter, is_starred)
SELECT u.id, 'Technical round', '{"and":[{"field":"cf.round","op":"in","values":["Technical"]}]}'::jsonb, false
FROM public.users u WHERE u.role = 'recruiter'
ON CONFLICT DO NOTHING;
