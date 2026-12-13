-- PIECE 2: gate records

-- 1. Distance in metres between two GPS points
create or replace function public.distance_m(
  lat1 double precision, lon1 double precision,
  lat2 double precision, lon2 double precision
)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) *
    power(sin(radians(lon2 - lon1) / 2), 2)
  ))
$$;

-- 2. The gate records table
create table public.gate_records (
  id bigint generated always as identity primary key,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  recorded_at timestamptz not null default now(),
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  distance_m double precision,
  inside_school boolean not null default false,
  method text not null default 'phone'
    check (method in ('phone', 'gate_kiosk')),
  selfie_path text,
  status text not null default 'ok'
    check (status in ('ok', 'flagged', 'approved', 'rejected')),
  flag_reason text
);
create index on public.gate_records (teacher_id, recorded_at desc);
create index on public.gate_records (recorded_at desc);

-- 3. Lock it: read-only for teachers, Director can approve or reject
alter table public.gate_records enable row level security;

create policy "gate read own or management" on public.gate_records
  for select to authenticated
  using (teacher_id = (select auth.uid())
         or public.my_role() in ('director', 'deputy', 'dos'));

create policy "gate director update" on public.gate_records
  for update to authenticated
  using (public.my_role() = 'director')
  with check (public.my_role() = 'director');

-- 4. The only way to add a record: this function
create or replace function public.record_gate(
  p_kind text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy double precision default null,
  p_selfie_path text default null
)
returns public.gate_records
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.settings;
  v_distance double precision;
  v_inside boolean := false;
  v_reason text;
  rec public.gate_records;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in';
  end if;
  if p_kind not in ('in', 'out') then
    raise exception 'kind must be in or out';
  end if;

  select * into s from public.settings where id = 1;

  if p_lat is null or p_lng is null then
    v_reason := 'No location received';
  elsif s.latitude is null or s.longitude is null then
    v_reason := 'School location not set';
  else
    v_distance := public.distance_m(p_lat, p_lng, s.latitude, s.longitude);
    v_inside := v_distance <= s.radius_m;
    if not v_inside then
      v_reason := 'Outside school area';
    end if;
  end if;

  insert into public.gate_records
    (teacher_id, kind, latitude, longitude, accuracy_m, distance_m,
     inside_school, method, selfie_path, status, flag_reason)
  values
    ((select auth.uid()), p_kind, p_lat, p_lng, p_accuracy, v_distance,
     v_inside, 'phone', p_selfie_path,
     case when v_inside then 'ok' else 'flagged' end, v_reason)
  returning * into rec;

  return rec;
end;
$$;

-- 5. Only signed-in users may call it
revoke execute on function public.record_gate(text, double precision, double precision, double precision, text) from public, anon;
grant execute on function public.record_gate(text, double precision, double precision, double precision, text) to authenticated;