-- Candidate dashboard: book the free call up to 3 weeks ahead (the calendar shows 3 weeks).
-- Times within the first week still go through the email service (book-call); later times are saved here,
-- with the same checks: a real call slot (Mon–Fri, on the hour 09:00–16:00 Malta), at least 12 hours ahead,
-- at most 22 days ahead, still free, and a confirmed call can't be moved in its last 12 hours.
-- The request lands in Admin → Awaiting confirmation like any other. Safe to run more than once.
create or replace function public.book_call_later(p_consultation_id uuid, p_at timestamptz)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  c public.consultations;
  v_local timestamp := p_at at time zone 'Europe/Malta';
begin
  select * into c from public.consultations where id = p_consultation_id and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_ALLOWED'; end if;
  if p_at is null or p_at < now() + interval '12 hours' or p_at > now() + interval '22 days'
     or extract(isodow from v_local) > 5
     or extract(minute from v_local) <> 0 or extract(second from v_local) <> 0
     or extract(hour from v_local) < 9 or extract(hour from v_local) > 16 then
    raise exception 'INVALID_TIME';
  end if;
  if c.call_status = 'confirmed' and c.preferred_call_at is not null and c.preferred_call_at < now() + interval '12 hours' then
    raise exception 'TOO_LATE';
  end if;
  if exists (
    select 1 from public.consultations o
    where o.id <> c.id and o.call_status in ('confirmed', 'requested') and o.call_declined_at is null
      and o.preferred_call_at is not null
      and o.preferred_call_at < p_at + interval '20 minutes' and o.preferred_call_at + interval '20 minutes' > p_at
  ) then
    raise exception 'TAKEN';
  end if;

  update public.consultations
    set call_status = 'requested',
        preferred_call_at = p_at,
        requested_call_times = array[p_at],
        suggested_call_at = null,
        call_declined_at = null,
        call_requested_at = now(),
        request_reminder_at = null,
        reminder_24h_at = null,
        reminder_1h_at = null,
        booked_via = 'dashboard',
        call_confirm_token = coalesce(call_confirm_token, gen_random_uuid()),
        meeting_url = case when preferred_call_at is distinct from p_at then null else meeting_url end,
        status = case when status = 'not_interested' then 'new' else status end
    where id = c.id;
  return p_at;
end $$;
revoke all on function public.book_call_later(uuid, timestamptz) from public, anon;
grant execute on function public.book_call_later(uuid, timestamptz) to authenticated;
