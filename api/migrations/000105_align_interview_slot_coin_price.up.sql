-- Align recruitment interview slot coin price with actual AI cost (~4x practice interview cost,
-- including video analysis and JD/question-bank overhead). Existing funded postings keep their
-- stored slot price so refunds are unaffected.
INSERT INTO public.business_settings
SELECT (jsonb_populate_record(s, jsonb_build_object(
    'id', gen_random_uuid(),
    'version', s.version + 1,
    'interview_slot_price_coins', GREATEST(s.practice_price_coins * 4, 20),
    'created_at', now()
))).*
FROM public.business_settings AS s
WHERE s.version = (SELECT max(version) FROM public.business_settings)
  AND s.interview_slot_price_coins <= s.practice_price_coins;
