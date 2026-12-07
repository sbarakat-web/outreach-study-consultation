-- "Ask the candidate to confirm" (lead pop-up): queue ONE email to ONE candidate for the existing every-minute
-- sender (process-marketing-followups → processDueSends). No edge function deploy needed.
-- Safe to run more than once.
create or replace function public.queue_confirm_email(p_consultation_id uuid, p_at timestamptz, p_subject text, p_message text)
returns uuid -- the marketing_sends id, to follow its status
language plpgsql security definer set search_path = '' as $$
declare
  c public.consultations;
  v_email text;
  v_template text := 'reminder-ask-' || gen_random_uuid(); -- "reminder-…" ids are hidden from the Templates tab
  v_campaign uuid;
  v_send uuid;
  v_subject text := left(trim(coalesce(p_subject, '')), 200);
  v_message text := left(trim(replace(coalesce(p_message, ''), E'\r', '')), 5000);
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if v_subject = '' or v_message = '' then raise exception 'INVALID_INPUT'; end if;
  -- Locked, so a double click cannot queue two emails.
  select * into c from public.consultations where id = p_consultation_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if c.call_status = 'confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
  if p_at is null or coalesce(c.preferred_call_at, c.requested_call_times[1]) is distinct from p_at then raise exception 'TIME_CHANGED'; end if;
  v_email := lower(trim(c.email));
  -- The sender skips people who opted out; say so instead of queueing an email that never goes.
  if exists (select 1 from public.marketing_preferences p where p.email = v_email and (p.unsubscribed_at is not null or not p.deadlines)) then
    raise exception 'UNSUBSCRIBED';
  end if;
  if exists (
    select 1 from public.marketing_sends s join public.marketing_campaigns m on m.id = s.campaign_id
    where s.consultation_id = c.id and m.segment ->> 'kind' = 'ask_confirm' and s.status in ('pending', 'sending')
  ) then
    raise exception 'ALREADY_QUEUED';
  end if;

  insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, blocks)
  select v_template, 'Ask to confirm · ' || c.full_name, v_subject, '', 'Please reply to confirm your appointment time', 'deadlines',
    jsonb_agg(jsonb_build_object('id', 't' || t.i, 'type', 'text', 'text', case when t.p like '📅%' then '**' || replace(t.p, E'\n', E'**\n**') || '**' else t.p end) order by t.i)
  from regexp_split_to_table(v_message, E'\n{2,}') with ordinality as t(p, i);

  insert into public.marketing_campaigns (name, template_id, subject_a, topic, segment, scheduled_at, local_morning, status, recipients, created_by)
  values ('Ask to confirm · ' || c.full_name, v_template, v_subject, 'deadlines', jsonb_build_object('kind', 'ask_confirm'), now(), false, 'sending', 1, auth.uid())
  returning id into v_campaign;

  insert into public.marketing_sends (campaign_id, consultation_id, email, status, send_after)
  values (v_campaign, c.id, v_email, 'pending', now())
  returning id into v_send;
  return v_send;
end $$;
revoke all on function public.queue_confirm_email(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.queue_confirm_email(uuid, timestamptz, text, text) to authenticated;
