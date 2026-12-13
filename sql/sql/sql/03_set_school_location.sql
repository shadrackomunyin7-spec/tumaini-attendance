-- PIECE 3a: school location
-- TEST COORDINATES (Eldoret, Iten Rd).
-- REPLACE with the real Tumaini School Academy coordinates before launch.
update public.settings
set latitude = 0.554913,
    longitude = 35.314750,
    radius_m = 1000
where id = 1;

select school_name, latitude, longitude, radius_m from public.settings;