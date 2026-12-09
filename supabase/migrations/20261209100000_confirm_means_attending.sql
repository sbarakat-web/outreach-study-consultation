-- Confirming a call now means the candidate already said YES: the team asks them first ("Ask the candidate to
-- confirm") and confirms only after their reply. So a confirmed call is marked "Will attend" straight away, gets no
-- attendance deadline, no "reply YES" request in the confirmed email/WhatsApp, and is never cancelled automatically.
-- Done in the database, so it works with the email service as it is deployed now. Safe to run more than once.
create or replace function public.confirmed_call_attending()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.call_status = 'confirmed' and (
    new.attendance_deadline is not null -- set by the confirm step: drop it
    or tg_op = 'INSERT'
    or old.call_status is distinct from 'confirmed' -- newly confirmed
    or old.preferred_call_at is distinct from new.preferred_call_at -- confirmed again at a new time
  ) then
    new.attendance_deadline := null;
    new.attendance_confirmed_at := coalesce(new.attendance_confirmed_at, now());
  end if;
  return new;
end $$;

drop trigger if exists consultations_confirmed_call_attending on public.consultations;
create trigger consultations_confirmed_call_attending
  before insert or update on public.consultations
  for each row execute function public.confirmed_call_attending();

-- Calls already confirmed and still waiting for a YES: no automatic cancellation any more.
update public.consultations
  set attendance_deadline = null,
      attendance_confirmed_at = coalesce(attendance_confirmed_at, now())
  where call_status = 'confirmed' and attendance_deadline is not null;
