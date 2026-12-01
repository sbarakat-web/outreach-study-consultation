-- An agent books (or changes) the free call for one of their students, like a candidate does from their dashboard:
-- the time is held as "Awaiting confirmation" and the team confirms it with the Meet link as usual.
create or replace function public.agent_request_call(p_consultation_id uuid, p_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me text := public.my_email();
  c public.consultations;
begin
  if not public.agent_owns(p_consultation_id) then
    raise exception 'NOT_ALLOWED';
  end if;
  select * into c from public.consultations where id = p_consultation_id;

  if p_at is null or p_at < now() + interval '2 hours' or p_at > now() + interval '60 days' then
    raise exception 'INVALID_TIME';
  end if;
  -- A confirmed call can still be changed until 12 hours before it starts.
  if c.call_status = 'confirmed' and c.preferred_call_at is not null and c.preferred_call_at < now() + interval '12 hours' then
    raise exception 'TOO_LATE';
  end if;
  -- Same 20-minute clash rule as the candidate booking.
  if exists (
    select 1 from public.consultations o
    where o.id <> p_consultation_id
      and o.call_status in ('confirmed', 'requested')
      and o.call_declined_at is null
      and o.preferred_call_at > p_at - interval '20 minutes'
      and o.preferred_call_at < p_at + interval '20 minutes'
  ) then
    raise exception 'TAKEN';
  end if;

  update public.consultations set
    call_status = 'requested',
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
    meeting_url = case when c.preferred_call_at is distinct from p_at then null else meeting_url end,
    status = case when status = 'not_interested' then 'new' else status end,
    tracking = coalesce(tracking, '{}'::jsonb) || jsonb_build_object('call_booked_by_agent', v_me, 'call_booked_by_agent_at', now())
  where id = p_consultation_id;
end $$;

revoke all on function public.agent_request_call from public;
grant execute on function public.agent_request_call to authenticated;
