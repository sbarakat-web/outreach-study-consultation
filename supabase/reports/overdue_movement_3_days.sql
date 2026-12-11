-- REPORT (read-only, changes nothing): the Overdue page (/admin/overdue) and what moved there in the last 3 days.
-- Overdue = confirmed call whose time passed 20+ minutes ago with no session result (same rule as the page).
-- Run in the Supabase SQL editor. Times are Malta time.
with p as (select 'ncalleja@outreachrecruitment.net'::text as nikolai, now() - interval '3 days' as since),
leads as (
  select c.* from public.consultations c
  where coalesce(c.tracking ->> 'source', '') <> 'school_visa_process'
),
rows as (
  -- 1) Leads that LEFT Overdue in the last 3 days: a result was recorded for a call that had already passed.
  select 1 as sec, c.session_outcome_at as sort_at,
    '✅ Result recorded (left Overdue)' as section, c.full_name as lead,
    to_char(c.preferred_call_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') as call_time,
    case c.session_outcome when 'interviewed' then 'Interviewed' when 'no_attendance' then 'No show' when 'no_longer_interested' then 'No longer interested' when 'missed_call' then 'Missed call' else c.session_outcome end
      || ' — on ' || to_char(c.session_outcome_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') as what_happened
  from leads c, p
  where c.session_outcome_at >= p.since
    and c.session_outcome_at > coalesce(c.preferred_call_at, c.session_outcome_at) + interval '20 minutes'
  union all
  -- 2) Leads still on Overdue now, with their latest movement.
  select 2, c.preferred_call_at,
    '⚠️ Still overdue (' || greatest(0, (now()::date - (c.preferred_call_at at time zone 'Europe/Malta')::date)) || ' days)',
    c.full_name,
    to_char(c.preferred_call_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI'),
    coalesce(
      (select '💬 ' || coalesce(split_part(h.changed_by, '@', 1), 'system') || ' edited the comments '
              || to_char(h.changed_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') || ': ' || left(coalesce(h.new_text, ''), 60)
       from public.comment_history h, p
       where h.consultation_id = c.id and h.changed_at >= p.since and not h.before_history
       order by h.changed_at desc limit 1),
      case when c.updated_at >= (select since from p)
        then 'Lead changed ' || to_char(c.updated_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') || ' (no comment)'
        else 'NO MOVEMENT in 3 days' end)
  from leads c
  where c.call_status = 'confirmed' and c.call_declined_at is null and c.status <> 'not_interested'
    and c.preferred_call_at is not null and c.session_outcome is null
    and c.preferred_call_at + interval '20 minutes' <= now()
  union all
  -- 3) Nikolai's sign-ins / app activity in the last 3 days.
  select 3, a.created_at, '👤 Nikolai in the app', null,
    to_char(a.created_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI'),
    case a.payload ->> 'action' when 'login' then 'Signed in' when 'token_refreshed' then 'Active (app open)' when 'logout' then 'Signed out' else a.payload ->> 'action' end
  from auth.audit_log_entries a, p
  where lower(a.payload ->> 'actor_username') = p.nikolai and a.created_at >= p.since
)
select section, lead, call_time as "call / time", what_happened as "what happened"
from rows
order by sec, sort_at desc;
