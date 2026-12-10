-- REPORT (read-only, changes nothing): did Nikolai use the online-session portal yesterday and today?
-- Run in the Supabase SQL editor. Times are Malta time. One table, newest first.
with p as (
  select 'ncalleja@outreachrecruitment.net'::text as email,
         (now() at time zone 'Europe/Malta')::date - 1 as day_from
),
events as (
  -- Sign-ins and "still using the app" signals (the session refreshes about every hour while a page is open).
  select a.created_at as at,
         case a.payload ->> 'action' when 'login' then '🔑 Signed in' when 'token_refreshed' then '🟢 Active (app open)' when 'logout' then '🚪 Signed out' else a.payload ->> 'action' end as what,
         null::text as lead, null::text as detail
  from auth.audit_log_entries a, p
  where lower(a.payload ->> 'actor_username') = p.email and a.created_at >= p.day_from
  union all
  -- His private sign-in link (/loginnikki).
  select l.last_used_at, '🔗 Used his sign-in link', null, null
  from public.presenter_links l, p where l.email = p.email and l.last_used_at >= p.day_from
  union all
  -- Results recorded in the session portal (only Nikolai and admins can record them).
  select c.session_outcome_at,
         '🎓 Recorded session result',
         c.full_name,
         case c.session_outcome when 'interviewed' then 'Interviewed' when 'no_attendance' then 'No show' when 'no_longer_interested' then 'No longer interested' when 'missed_call' then 'Missed call' else c.session_outcome end
  from public.consultations c, p where c.session_outcome_at >= p.day_from
  union all
  -- Comments he wrote or changed.
  select h.changed_at, '💬 Edited a comment', c.full_name, left(h.new_text, 80)
  from public.comment_history h join public.consultations c on c.id = h.consultation_id, p
  where h.changed_by = p.email and h.changed_at >= p.day_from
  union all
  -- Calls that were booked for these days, and whether a result was recorded.
  select c.preferred_call_at, '📅 Call booked for this time', c.full_name,
         coalesce('result: ' || c.session_outcome, 'NO RESULT RECORDED')
  from public.consultations c, p
  where c.call_status = 'confirmed' and c.preferred_call_at >= p.day_from and c.preferred_call_at < now() + interval '1 day'
)
select "when (Malta)", what, lead, detail from (
  select at as sort_at, to_char(at at time zone 'Europe/Malta', 'Dy DD Mon, HH24:MI') as "when (Malta)", what, lead, detail
  from events
  union all
  select 'infinity'::timestamptz, to_char(u.last_sign_in_at at time zone 'Europe/Malta', 'Dy DD Mon YYYY, HH24:MI'), '⏱ Last sign-in ever', null, null
  from auth.users u, p where lower(u.email) = p.email
) r
order by sort_at desc;
