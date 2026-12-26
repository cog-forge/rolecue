-- The posting form and the job board filter offer one list of places (frontend/src/features/locations/places.ts):
-- the 34 provinces and cities of today, and "Remote". A posting whose whole location is another spelling of one of
-- them takes the listed name, so the filter finds it. A location with an address, or a place that is not listed, is
-- left as its Recruiter wrote it.
BEGIN;

UPDATE public.job_postings jp
SET location = place.name
FROM (VALUES
    ('Hồ Chí Minh', ARRAY['hồ chí minh', 'ho chi minh', 'ho chi minh city', 'hcm', 'hcmc', 'hcm city', 'tphcm',
        'tp hcm', 'tp.hcm', 'tp. hcm', 'tp hồ chí minh', 'tp.hồ chí minh', 'tp. hồ chí minh', 'tp ho chi minh',
        'tp. ho chi minh', 'thành phố hồ chí minh', 'thanh pho ho chi minh', 'sài gòn', 'sai gon', 'saigon']),
    ('Hà Nội', ARRAY['hà nội', 'ha noi', 'hanoi', 'hn', 'tp hà nội', 'tp. hà nội', 'thành phố hà nội', 'hanoi city']),
    ('Đà Nẵng', ARRAY['đà nẵng', 'da nang', 'danang', 'tp đà nẵng', 'tp. đà nẵng', 'thành phố đà nẵng', 'da nang city']),
    ('Hải Phòng', ARRAY['hải phòng', 'hai phong', 'haiphong', 'tp hải phòng', 'tp. hải phòng', 'thành phố hải phòng']),
    ('Cần Thơ', ARRAY['cần thơ', 'can tho', 'cantho', 'tp cần thơ', 'tp. cần thơ', 'thành phố cần thơ']),
    ('Huế', ARRAY['huế', 'hue', 'tp huế', 'tp. huế', 'thành phố huế', 'thừa thiên huế', 'thừa thiên - huế']),
    ('Remote', ARRAY['remote', 'từ xa', 'làm việc từ xa', 'làm từ xa', 'work from home'])
) AS place(name, spellings)
WHERE lower(btrim(jp.location)) = ANY (place.spellings) AND jp.location <> place.name;

COMMIT;
