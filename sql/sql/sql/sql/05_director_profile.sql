-- PIECE 3c: profile for the Director's new login
insert into public.profiles (id, full_name, phone, role, has_smartphone)
select u.id, 'Achangu Hudson', null, 'director', true
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

select p.full_name, p.role, u.email
from public.profiles p
join auth.users u on u.id = p.id;