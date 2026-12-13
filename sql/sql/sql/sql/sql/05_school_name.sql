update public.settings
set school_name = 'Onyunyur Tumaini Academy'
where id = 1
returning school_name;