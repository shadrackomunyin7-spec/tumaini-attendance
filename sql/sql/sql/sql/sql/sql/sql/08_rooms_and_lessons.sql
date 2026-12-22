-- PIECE 9: classrooms, QR codes and lesson scans
-- Run this ONCE.

-- 1. A secret code for each room. Only the Director can read these.
create table public.room_tokens (
  room_id bigint primary key references public.rooms (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);

alter table public.room_tokens enable row level security;

create policy "room tokens director only" on public.room_tokens
  for all to authenticated
  using (public.my_role() = 'director')
  with check (public.my_role() = 'director');

-- give any room that already exists a code
insert into public.room_tokens (room_id)
select id from public.rooms
on conflict do nothing;

-- 2. Lesson scans: one row each time a teacher enters or leaves a classroom
create table public.lesson_scans (
  id bigint generated always as identity primary key,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  room_id bigint not null references public.rooms (id),
  slot_id bigint references public.timetable_slots (id),
  kind text not null check (kind in ('in', 'out')),
  scanned_at timestamptz not null default now(),
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  distance_m double precision,
  inside_school boolean not null default false,
  had_gate_checkin boolean not null default false,
  selfie_path text,
  status text not null default 'ok'
    check (status in ('ok', 'flagged', 'approved', 'rejected')),
  flag_reason text
);
create index on public.lesson_scans (teacher_id, scanned_at desc);
create index on public.lesson_scans (scanned_at desc);

alter table public.lesson_scans enable row level security;

create policy "scans read own or management" on public.lesson_scans
  for select to authenticated
  using (teacher_id = (select auth.uid())
         or public.my_role() in ('director', 'deputy', 'dos'));

create policy "scans director update" on public.lesson_scans
  for update to authenticated
  using (public.my_role() = 'director')
  with check (public.my_role() = 'director');

-- a switched-off teacher cannot add scans (same rule as gate records)
create or replace function public.block_inactive_teacher()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.teacher_id and p.active
  ) then
    raise exception 'This account has been switched off. Contact the Director.';
  end if;
  return new;
end;
$$;

create trigger lesson_scans_block_inactive
before insert on public.lesson_scans
for each row
execute function public.block_inactive_teacher();

-- 3. Director: add a classroom (and its code)
create or replace function public.add_room(p_name text)
returns public.rooms
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rooms;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if public.my_role() is distinct from 'director' then
    raise exception 'Only the Director can add classrooms';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'Enter a room name of 1 to 40 characters';
  end if;

  insert into public.rooms (name) values (v_name) returning * into r;
  insert into public.room_tokens (room_id) values (r.id);
  return r;
end;
$$;

-- 4. Director: make a new code for a room (the old printed QR stops working)
create or replace function public.renew_room_token(p_room_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if public.my_role() is distinct from 'director' then
    raise exception 'Only the Director can renew classroom codes';
  end if;

  update public.room_tokens
  set token = replace(gen_random_uuid()::text, '-', ''),
      created_at = now()
  where room_id = p_room_id
  returning token into v_token;

  if v_token is null then
    raise exception 'Classroom not found';
  end if;
  return v_token;
end;
$$;

-- 5. Teacher: which room is this code for? (null if the code is not valid)
create or replace function public.room_name_for_token(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.name
  from public.room_tokens t
  join public.rooms r on r.id = t.room_id
  where t.token = p_token
    and (select auth.uid()) is not null
$$;

-- 6. Teacher: record entering or leaving a classroom
create or replace function public.record_lesson_scan(
  p_token text,
  p_kind text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy double precision default null,
  p_selfie_path text default null
)
returns public.lesson_scans
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.settings;
  v_uid uuid := (select auth.uid());
  v_room public.rooms;
  v_distance double precision;
  v_inside boolean := false;
  v_selfie text := null;
  v_slot_id bigint := null;
  v_gate boolean := false;
  v_local timestamp := (now() at time zone 'Africa/Nairobi');
  v_day_start timestamptz;
  v_reasons text[] := '{}';
  rec public.lesson_scans;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;
  if p_kind not in ('in', 'out') then
    raise exception 'kind must be in or out';
  end if;

  select r.* into v_room
  from public.room_tokens t
  join public.rooms r on r.id = t.room_id
  where t.token = p_token;
  if not found then
    raise exception 'This code is not valid. Ask the Director for a new one.';
  end if;

  select * into s from public.settings where id = 1;

  -- is the phone inside the school area?
  if p_lat is null or p_lng is null then
    v_reasons := array_append(v_reasons, 'No location received');
  elsif s.latitude is null or s.longitude is null then
    v_reasons := array_append(v_reasons, 'School location not set');
  else
    v_distance := public.distance_m(p_lat, p_lng, s.latitude, s.longitude);
    v_inside := v_distance <= s.radius_m;
    if not v_inside then
      v_reasons := array_append(v_reasons, 'Outside school area');
    end if;
  end if;

  -- did the teacher check in at the gate today (Kenya time)?
  v_day_start := date_trunc('day', v_local) at time zone 'Africa/Nairobi';
  select exists (
    select 1 from public.gate_records g
    where g.teacher_id = v_uid
      and g.kind = 'in'
      and g.status in ('ok', 'approved')
      and g.recorded_at >= v_day_start
  ) into v_gate;
  if not v_gate then
    v_reasons := array_append(v_reasons, 'No gate check-in today');
  end if;

  -- is there a lesson for this teacher in this room around now?
  -- (only checked once the teacher has lessons in the timetable)
  if exists (select 1 from public.timetable_slots where teacher_id = v_uid) then
    select ts.id into v_slot_id
    from public.timetable_slots ts
    where ts.teacher_id = v_uid
      and ts.room_id = v_room.id
      and ts.day_of_week = extract(isodow from v_local)::int
      and ts.effective_from <= v_local::date
      and v_local::time >= ts.start_time - make_interval(mins => s.grace_minutes)
      and v_local::time <= ts.end_time + make_interval(mins => s.grace_minutes)
    order by ts.effective_from desc, ts.start_time
    limit 1;

    if v_slot_id is null then
      v_reasons := array_append(v_reasons, 'No lesson scheduled here now');
    end if;
  end if;

  -- accept the selfie only if it is in the caller's own folder and the file exists
  if p_selfie_path is not null
     and split_part(p_selfie_path, '/', 1) = v_uid::text
     and exists (
       select 1 from storage.objects o
       where o.bucket_id = 'selfies' and o.name = p_selfie_path
     ) then
    v_selfie := p_selfie_path;
  end if;
  if v_selfie is null and s.require_selfie then
    v_reasons := array_append(v_reasons, 'No selfie');
  end if;

  insert into public.lesson_scans
    (teacher_id, room_id, slot_id, kind, latitude, longitude, accuracy_m,
     distance_m, inside_school, had_gate_checkin, selfie_path, status, flag_reason)
  values
    (v_uid, v_room.id, v_slot_id, p_kind, p_lat, p_lng, p_accuracy,
     v_distance, v_inside, v_gate, v_selfie,
     case when cardinality(v_reasons) = 0 then 'ok' else 'flagged' end,
     nullif(array_to_string(v_reasons, '; '), ''))
  returning * into rec;

  return rec;
end;
$$;

-- 7. Who may call what
revoke execute on function public.add_room(text) from public, anon;
revoke execute on function public.renew_room_token(bigint) from public, anon;
revoke execute on function public.room_name_for_token(text) from public, anon;
revoke execute on function public.record_lesson_scan(text, text, double precision, double precision, double precision, text) from public, anon;

grant execute on function public.add_room(text) to authenticated;
grant execute on function public.renew_room_token(bigint) to authenticated;
grant execute on function public.room_name_for_token(text) to authenticated;
grant execute on function public.record_lesson_scan(text, text, double precision, double precision, double precision, text) to authenticated;