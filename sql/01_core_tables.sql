-- PIECE 1: core tables for Tumaini School Academy

-- 1. People (one row per user, linked to Supabase login)
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  phone text unique,
  role text not null default 'teacher'
    check (role in ('director', 'deputy', 'dos', 'teacher')),
  has_smartphone boolean not null default true,
  photo_path text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. School settings (always exactly one row)
create table public.settings (
  id int primary key default 1 check (id = 1),
  school_name text not null default 'Tumaini School Academy',
  latitude double precision,
  longitude double precision,
  radius_m int not null default 1000,
  grace_minutes int not null default 10,
  latest_checkout time not null default '17:30'
);
insert into public.settings (id) values (1) on conflict do nothing;

-- 3. Subjects, classes, rooms
create table public.subjects (
  id bigint generated always as identity primary key,
  name text not null unique
);

create table public.classes (
  id bigint generated always as identity primary key,
  name text not null unique
);

create table public.rooms (
  id bigint generated always as identity primary key,
  name text not null unique
);

-- 4. Timetable: one row per lesson slot
create table public.timetable_slots (
  id bigint generated always as identity primary key,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  subject_id bigint not null references public.subjects (id),
  class_id bigint not null references public.classes (id),
  room_id bigint references public.rooms (id),
  day_of_week int not null check (day_of_week between 1 and 5),
  start_time time not null,
  end_time time not null,
  effective_from date not null default current_date,
  check (end_time > start_time)
);
create index on public.timetable_slots (teacher_id);
create index on public.timetable_slots (day_of_week, start_time);

-- 5. Helper: who is the logged-in user? (security definer avoids RLS loops)
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

-- 6. Lock everything with row-level security
alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.subjects enable row level security;
alter table public.classes enable row level security;
alter table public.rooms enable row level security;
alter table public.timetable_slots enable row level security;

-- profiles: see your own row; management sees all; director edits all
create policy "profiles read own or management" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.my_role() in ('director', 'deputy', 'dos'));
create policy "profiles director all" on public.profiles
  for all to authenticated
  using (public.my_role() = 'director')
  with check (public.my_role() = 'director');

-- settings, subjects, classes, rooms: everyone signed in can read; director edits
create policy "settings read" on public.settings
  for select to authenticated using (true);
create policy "settings director write" on public.settings
  for update to authenticated
  using (public.my_role() = 'director') with check (public.my_role() = 'director');

create policy "subjects read" on public.subjects
  for select to authenticated using (true);
create policy "subjects director write" on public.subjects
  for all to authenticated
  using (public.my_role() = 'director') with check (public.my_role() = 'director');

create policy "classes read" on public.classes
  for select to authenticated using (true);
create policy "classes director write" on public.classes
  for all to authenticated
  using (public.my_role() = 'director') with check (public.my_role() = 'director');

create policy "rooms read" on public.rooms
  for select to authenticated using (true);
create policy "rooms director write" on public.rooms
  for all to authenticated
  using (public.my_role() = 'director') with check (public.my_role() = 'director');

-- timetable: teachers see their own slots; management sees all; director edits
create policy "timetable read own or management" on public.timetable_slots
  for select to authenticated
  using (teacher_id = (select auth.uid()) or public.my_role() in ('director', 'deputy', 'dos'));
create policy "timetable director write" on public.timetable_slots
  for all to authenticated
  using (public.my_role() = 'director') with check (public.my_role() = 'director');