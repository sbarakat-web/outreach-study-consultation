-- 1) Email template "Start 2027 — Instagram video" (Email marketing → Templates), built around
--    https://www.instagram.com/p/DhDXn28CetQ/ for candidates who already created an account.
-- 2) Campaigns → Audience "Candidates with an account" (and "All leads"), counted and queued in the database
--    for the every-minute sender, so no edge function deploy is needed.
-- Standalone: also works if the earlier "All leads" file was never run. Safe to run more than once.

insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, is_system, blocks) values
('start-2027-video', 'Start 2027 — Instagram video', '{name}, start 2027 in Malta 🇲🇹', '',
  'A new destination, a new start. Watch our short video and take the next step.', 'news', false,
  '[{"id":"h1","type":"heading","text":"Start 2027 🇲🇹"},
    {"id":"t1","type":"text","text":"Hi {name},\n\nA new year is the perfect moment for a fresh start. Malta is a new destination: a place to learn, a place to grow, and a place full of possibilities."},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/email/start-2027-video.jpg","alt":"▶ Watch the video: your future starts in Malta","href":"https://www.instagram.com/p/DhDXn28CetQ/"},
    {"id":"b1","type":"button","label":"▶ Watch the video","href":"https://www.instagram.com/p/DhDXn28CetQ/"},
    {"id":"d1","type":"divider"},
    {"id":"t2","type":"text","text":"At **Outreach Recruitment**, we believe education opens doors. We are here to support you at every step, towards your academic, personal and professional goals."},
    {"id":"t3","type":"text","text":"🎓 Discover new study opportunities\n🌍 Learn in an international environment\n🤝 Build meaningful connections\n🚀 Take the next step towards your future"},
    {"id":"t4","type":"text","text":"**Ready to start your journey?** Your account is ready. Open your dashboard to book your free call, choose your programme and upload your documents."},
    {"id":"b2","type":"button","label":"Open my dashboard","href":"{dashboard_link}"},
    {"id":"t5","type":"text","text":"Questions? Just reply to this email, we are happy to help."}]')
on conflict (id) do nothing;

create or replace function public.campaign_all_leads(p_topic text)
returns table (email text, full_name text, consultation_id uuid, tz text)
language sql stable security definer set search_path = '' as $$
  with leads as (
    select distinct on (lower(trim(c.email))) lower(trim(c.email)) as email, c.full_name, c.id as consultation_id, nullif(c.tracking ->> 'tz', '') as tz
    from public.consultations c
    where nullif(trim(c.email), '') is not null and coalesce(c.tracking ->> 'source', '') <> 'school_visa_process'
    order by lower(trim(c.email)), c.created_at desc
  ), contacts as (
    select m.email, m.full_name, null::uuid, null::text
    from public.marketing_contacts m
    where m.status not in ('unsubscribed', 'failed') and not exists (select 1 from leads l where l.email = m.email)
  )
  select a.* from (select * from leads union all select * from contacts) a
  where a.email like '%_@_%.__%'
    and not exists (
      select 1 from public.marketing_preferences p
      where p.email = a.email and (p.unsubscribed_at is not null or (p_topic = 'deadlines' and not p.deadlines) or (p_topic <> 'deadlines' and not p.news))
    )
$$;
revoke all on function public.campaign_all_leads(text) from public, anon, authenticated;


-- Audience size + a few first names. p_preset: 'all_leads' (default) or 'with_account'.
drop function if exists public.campaign_all_leads_count(text);
create or replace function public.campaign_all_leads_count(p_topic text, p_preset text default 'all_leads')
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  return (
    with a as (
      select l.* from public.campaign_all_leads(p_topic) l
      where p_preset <> 'with_account'
         or exists (select 1 from public.consultations c where c.id = l.consultation_id and c.user_id is not null)
    )
    select jsonb_build_object(
      'count', count(*),
      'candidates', count(*) filter (where consultation_id is not null),
      'contacts', count(*) filter (where consultation_id is null),
      'sample', coalesce((select jsonb_agg(split_part(s.full_name, ' ', 1)) from (select full_name from a limit 5) s), '[]'::jsonb))
    from a
  );
end $$;
revoke all on function public.campaign_all_leads_count(text, text) from public, anon;
grant execute on function public.campaign_all_leads_count(text, text) to authenticated;

-- Queue a just-created campaign for all leads. "Local morning": 09:00 in the candidate's time zone when known,
-- otherwise 09:00 Malta time.
create or replace function public.queue_campaign_all_leads(p_campaign uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  camp public.marketing_campaigns;
  v_base timestamptz;
  v_n int;
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  select * into camp from public.marketing_campaigns where id = p_campaign for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if camp.status not in ('draft', 'scheduled') then raise exception 'ALREADY_SENT'; end if;
  if camp.template_id is null then raise exception 'NO_TEMPLATE'; end if;
  v_base := greatest(coalesce(camp.scheduled_at, now()), now());

  with a as (
    select l.*, case when l.tz in (select name from pg_catalog.pg_timezone_names) then l.tz else 'Europe/Malta' end as zone
    from public.campaign_all_leads(camp.topic) l
    where coalesce(camp.segment ->> 'preset', 'all_leads') <> 'with_account'
       or exists (select 1 from public.consultations c where c.id = l.consultation_id and c.user_id is not null)
  ), numbered as (
    select a.*, row_number() over (order by a.email) as n,
      case when camp.local_morning then (
        select case when m9 >= v_base then m9 else m9 + interval '1 day' end
        from (select (((v_base at time zone a.zone)::date + time '09:00') at time zone a.zone) as m9) x
      ) else v_base end as at
    from a
  )
  insert into public.marketing_sends (campaign_id, consultation_id, email, full_name, variant, status, send_after)
  select camp.id, consultation_id, email, full_name, case when camp.subject_b is not null and n % 2 = 0 then 'b' else 'a' end, 'pending', at
  from numbered
  on conflict (campaign_id, email) do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'NO_RECIPIENTS'; end if;

  update public.marketing_campaigns
    set recipients = v_n,
        status = case when exists (select 1 from public.marketing_sends s where s.campaign_id = camp.id and s.send_after > now()) then 'scheduled' else 'sending' end
    where id = camp.id;
  return v_n;
end $$;
revoke all on function public.queue_campaign_all_leads(uuid) from public, anon;
grant execute on function public.queue_campaign_all_leads(uuid) to authenticated;
