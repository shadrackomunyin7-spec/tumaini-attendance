-- PIECE 8: a switched-off teacher cannot add check-in records,
-- even if they are still holding a sign-in from before they were switched off.
-- Run this ONCE.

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

create trigger gate_records_block_inactive
before insert on public.gate_records
for each row
execute function public.block_inactive_teacher();