-- One interview slot costs what one practice interview costs. The built-in default changed from 1 to the
-- practice price; an Admin's saved settings that still carry the old default of 1 get a new version with the
-- practice price. Postings already funded keep the price stored on them, so their refunds do not change.
INSERT INTO public.business_settings
SELECT (jsonb_populate_record(s, jsonb_build_object(
    'id', gen_random_uuid(),
    'version', s.version + 1,
    'interview_slot_price_coins', s.practice_price_coins,
    'created_at', now()
))).*
FROM public.business_settings AS s
WHERE s.version = (SELECT max(version) FROM public.business_settings)
  AND s.interview_slot_price_coins = 1
  AND s.practice_price_coins > 1;
