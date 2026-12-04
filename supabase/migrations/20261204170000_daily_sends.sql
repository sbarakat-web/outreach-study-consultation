-- Email marketing → Daily sends: send one template to everyone in Account invitations, N emails a day.
-- It is a normal campaign (marketing_campaigns + marketing_sends, segment.drip = settings), so the existing
-- every-minute sender (process-marketing-followups → processDueSends) sends it, with open/click/unsubscribe
-- tracking. Sends are spaced through the day: today from now until 21:00 Malta time (at least 40 minutes),
-- the next days over 8 hours from 09:00 Malta time.
-- Skipped: Boosting contacts (own tab), unsubscribed, bounced/failed, and people who already created an
-- account or applied / booked.

-- First name for each send (invitation contacts are not candidates, so there is no lead to read it from).
alter table public.marketing_sends add column if not exists full_name text;

-- Who would receive it right now.
create or replace function public.drip_audience()
returns table (email text, full_name text)
language sql stable security definer set search_path = '' as $$
  select m.email, m.full_name
  from public.marketing_contacts m
  where not m.boost
    and m.status not in ('unsubscribed', 'failed', 'account_created', 'booked', 'cancelled')
    and not exists (select 1 from public.marketing_preferences p where p.email = m.email and p.unsubscribed_at is not null)
    and not exists (select 1 from public.consultations c where lower(c.email) = m.email)
  order by m.created_at, m.email
$$;

create or replace function public.drip_audience_count()
returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  return (select count(*) from public.drip_audience());
end $$;

-- (Re)time the pending sends of a daily campaign: per_day a day. Today: from now until 21:00 Malta (at least
-- 40 minutes, so a late start still sends today's share); every following day: 09:00–17:00 Malta.
create or replace function public.drip_schedule(p_campaign uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_per int;
  v_gap interval;
  v_gap0 interval;
  v_done int;
  v_day0 date := (now() at time zone 'Europe/Malta')::date;
  n int;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  select greatest(1, coalesce((segment -> 'drip' ->> 'per_day')::int, 80)) into v_per from public.marketing_campaigns where id = p_campaign;
  if v_per is null then raise exception 'NOT_FOUND'; end if;
  v_gap := interval '480 minutes' / v_per;
  v_gap0 := least(interval '480 minutes', greatest(interval '40 minutes', ((v_day0 + time '21:00') at time zone 'Europe/Malta') - now())) / v_per;
  -- Already sent today (e.g. before a pause) counts towards today's share.
  select count(*) into v_done from public.marketing_sends
    where campaign_id = p_campaign and status in ('sent', 'sending') and (sent_at at time zone 'Europe/Malta')::date = v_day0;
  v_done := least(v_done, v_per);
  with ordered as (
    select id, row_number() over (order by created_at, email) - 1 + v_done as i
    from public.marketing_sends where campaign_id = p_campaign and status = 'pending'
  )
  update public.marketing_sends s
    set send_after = case
      when o.i / v_per = 0 then now() + (o.i - v_done) * v_gap0
      else ((v_day0 + (o.i / v_per)::int) + time '09:00') at time zone 'Europe/Malta' + (o.i % v_per) * v_gap
    end
    from ordered o where s.id = o.id;
  get diagnostics n = row_count;
  update public.marketing_campaigns
    set segment = jsonb_set(segment, '{drip,paused}', 'false'::jsonb), status = case when n > 0 then 'sending' else status end
    where id = p_campaign;
  return n;
end $$;

-- Start: create the campaign with everyone in the audience, then time it.
create or replace function public.drip_start(p_template text, p_per_day int, p_subject text, p_name text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.marketing_email_templates;
  v_id uuid;
  n int;
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if p_per_day is null or p_per_day < 1 or p_per_day > 500 then raise exception 'INVALID_INPUT: emails per day must be 1–500'; end if;
  select * into t from public.marketing_email_templates where id = p_template;
  if not found then raise exception 'INVALID_INPUT: template not found'; end if;
  insert into public.marketing_campaigns (name, template_id, subject_a, topic, segment, scheduled_at, local_morning, status, created_by)
  values (
    coalesce(nullif(trim(p_name), ''), 'Daily · ' || t.name),
    t.id,
    coalesce(nullif(trim(p_subject), ''), t.subject),
    case when t.topic in ('news', 'deadlines') then t.topic else 'news' end,
    jsonb_build_object('drip', jsonb_build_object('per_day', p_per_day, 'audience', 'invitations', 'paused', false)),
    now(), false, 'sending', auth.uid()
  )
  returning id into v_id;
  insert into public.marketing_sends (campaign_id, email, full_name, status, send_after)
  select v_id, a.email, a.full_name, 'pending', 'infinity' from public.drip_audience() a
  on conflict (campaign_id, email) do nothing;
  get diagnostics n = row_count;
  update public.marketing_campaigns set recipients = n, status = case when n = 0 then 'sent' else 'sending' end where id = v_id;
  perform public.drip_schedule(v_id);
  return jsonb_build_object('id', v_id, 'recipients', n);
end $$;

-- Pause: nothing more goes out until Resume (pending sends wait with no time).
create or replace function public.drip_pause(p_campaign uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  update public.marketing_sends set send_after = 'infinity' where campaign_id = p_campaign and status = 'pending';
  update public.marketing_campaigns set segment = jsonb_set(segment, '{drip,paused}', 'true'::jsonb) where id = p_campaign;
end $$;

-- Change emails per day and re-time what is left (also used by Resume).
create or replace function public.drip_set_rate(p_campaign uuid, p_per_day int)
returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if p_per_day is null or p_per_day < 1 or p_per_day > 500 then raise exception 'INVALID_INPUT: emails per day must be 1–500'; end if;
  update public.marketing_campaigns set segment = jsonb_set(segment, '{drip,per_day}', to_jsonb(p_per_day)) where id = p_campaign;
  return public.drip_schedule(p_campaign);
end $$;

-- Stop for good: the rest is cancelled.
create or replace function public.drip_stop(p_campaign uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  update public.marketing_sends set status = 'cancelled' where campaign_id = p_campaign and status = 'pending';
  update public.marketing_campaigns set status = 'cancelled' where id = p_campaign;
end $$;

revoke all on function public.drip_audience() from public, anon, authenticated;
revoke all on function public.drip_schedule(uuid) from public, anon;
revoke all on function public.drip_audience_count() from public, anon;
revoke all on function public.drip_start(text, int, text, text) from public, anon;
revoke all on function public.drip_pause(uuid) from public, anon;
revoke all on function public.drip_set_rate(uuid, int) from public, anon;
revoke all on function public.drip_stop(uuid) from public, anon;
grant execute on function public.drip_schedule(uuid) to authenticated;
grant execute on function public.drip_audience_count() to authenticated;
grant execute on function public.drip_start(text, int, text, text) to authenticated;
grant execute on function public.drip_pause(uuid) to authenticated;
grant execute on function public.drip_set_rate(uuid, int) to authenticated;
grant execute on function public.drip_stop(uuid) to authenticated;
