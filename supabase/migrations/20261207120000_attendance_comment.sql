-- "Will attend" is added to the lead's comments, however it was confirmed (admin button, email link, dashboard).
-- If it is undone, that is added too, so the comments stay true. Times are Malta time. Safe to run more than once.
create or replace function public.attendance_label(p_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select to_char(p_at at time zone 'Europe/Malta', 'Dy FMDD Mon YYYY, HH24:MI')
$$;

create or replace function public.comment_on_attendance()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_line text;
begin
  if old.attendance_confirmed_at is null and new.attendance_confirmed_at is not null then
    v_line := '✅ Will attend — confirmed ' || public.attendance_label(new.attendance_confirmed_at)
      || coalesce(' (call: ' || public.attendance_label(new.preferred_call_at) || ', Malta time)', ' (Malta time)');
  elsif old.attendance_confirmed_at is not null and new.attendance_confirmed_at is null
    and new.call_status = 'confirmed' and new.preferred_call_at is not distinct from old.preferred_call_at then
    v_line := '↩️ Attendance no longer confirmed';
  else
    return null;
  end if;
  -- A separate update, so the comment history records it as its own entry.
  update public.consultations
    set admin_notes = case when nullif(trim(admin_notes), '') is null then v_line else admin_notes || E'\n\n' || v_line end
    where id = new.id;
  return null;
end $$;
revoke all on function public.comment_on_attendance() from public, anon, authenticated;

drop trigger if exists consultations_attendance_comment on public.consultations;
create trigger consultations_attendance_comment
  after update of attendance_confirmed_at on public.consultations
  for each row execute function public.comment_on_attendance();

-- Calls from today on that were already confirmed: add the comment now.
with todo as (
  select c.id, '✅ Will attend — confirmed ' || public.attendance_label(c.attendance_confirmed_at)
    || ' (call: ' || public.attendance_label(c.preferred_call_at) || ', Malta time)' as line
  from public.consultations c
  where c.attendance_confirmed_at is not null and c.call_status = 'confirmed'
    and (c.preferred_call_at at time zone 'Europe/Malta')::date >= (now() at time zone 'Europe/Malta')::date
)
update public.consultations c
  set admin_notes = case when nullif(trim(c.admin_notes), '') is null then t.line else c.admin_notes || E'\n\n' || t.line end
  from todo t
  where c.id = t.id and position(t.line in coalesce(c.admin_notes, '')) = 0;
