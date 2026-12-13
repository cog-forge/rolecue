-- Earlier versions support the former default. Individual retired choices cannot be reconstructed.
UPDATE public.interview_setups
SET environment = 'cafe-3d'
WHERE environment = 'executive-3d';
