-- sql/04_save_school_location.sql (test values)
insert into public.settings (id, latitude, longitude, radius_m)
values (1, 0.554913, 35.314750, 20000)
on conflict (id) do update
set latitude = excluded.latitude,
    longitude = excluded.longitude,
    radius_m = excluded.radius_m;