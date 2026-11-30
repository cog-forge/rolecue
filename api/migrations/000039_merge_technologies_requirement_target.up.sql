-- The plain "technologies" list and the "technology" skill category meant the same thing to a
-- Recruiter, so the posting form offers one kind. Fold the old value into it.
UPDATE public.requirements SET target = 'technology' WHERE target = 'technologies';
