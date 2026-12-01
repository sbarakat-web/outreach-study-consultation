-- Online sessions: new outcome "Missed call" (we could not hold the call). The candidate goes back to
-- choosing a date and time on their dashboard, like when they first applied; the team sends an apology email.
alter table public.consultations drop constraint if exists consultations_session_outcome_check;
alter table public.consultations add constraint consultations_session_outcome_check
  check (session_outcome in ('interviewed', 'no_attendance', 'no_longer_interested', 'missed_call'));

create or replace function public.mark_candidate_session_outcome(_application_id uuid, _outcome text, _comment text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_label text;
  v_rebook boolean := _outcome in ('no_attendance', 'missed_call');
begin
  if not (public.is_admin() or public.is_session_presenter()) then
    raise exception 'NOT_ALLOWED';
  end if;
  if _outcome not in ('no_attendance', 'no_longer_interested', 'missed_call') then
    raise exception 'INVALID_OUTCOME';
  end if;
  v_label := case _outcome when 'no_attendance' then 'No Attendance' when 'missed_call' then 'Missed Call' else 'No Longer Interested' end;

  update public.consultations c
    set session_outcome = _outcome,
        session_outcome_at = now(),
        session_by = public.my_email(),
        call_status = case when v_rebook then 'none' else c.call_status end,
        requested_call_times = case when v_rebook then '{}'::timestamptz[] else c.requested_call_times end,
        preferred_call_at = null,
        meeting_url = case when _outcome = 'missed_call' then null else c.meeting_url end,
        reminder_24h_at = null,
        reminder_1h_at = null,
        status = case _outcome when 'no_longer_interested' then 'not_interested' when 'missed_call' then 'new' else 'no_show' end,
        call_declined_at = case when _outcome = 'no_longer_interested' then now() else c.call_declined_at end,
        admin_notes = concat_ws(E'\n', nullif(c.admin_notes, ''),
          '[Online Session - ' || v_label || '] ' || coalesce(nullif(trim(_comment), ''), 'No additional comment provided.'))
    where c.id = _application_id and public.is_booked_for_session(c);
  if not found then
    raise exception 'Candidate not found or not in the Booked Appointment stage';
  end if;
end $$;
