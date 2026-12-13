-- Keep existing setups ready, leaving incomplete or unknown choices untouched.
UPDATE public.interview_setups
SET environment = 'executive-3d'
WHERE environment IN ('office', 'cafe', 'balcony', 'office-3d', 'cafe-3d', 'meeting-3d');
