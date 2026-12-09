-- "Follow-up" tab (lead pop-up): queue ONE edited follow-up email to ONE candidate for the existing every-minute
-- sender (process-marketing-followups → processDueSends), and note it in the lead's comments. No edge function
-- deploy needed. p_kind: 'booked_unconfirmed' (booked, never confirmed) or 'not_booked' (contacted, never booked).
-- A paragraph that is only a link becomes a button. Safe to run more than once.
create or replace function public.queue_follow_up_email(p_consultation_id uuid, p_kind text, p_subject text, p_message text, p_sender text default null)
returns uuid -- the marketing_sends id, to follow its status
language plpgsql security definer set search_path = '' as $$
declare
  c public.consultations;
  v_email text;
  v_template text := 'reminder-followup-' || gen_random_uuid(); -- "reminder-…" ids are hidden from the Templates tab
  v_campaign uuid;
  v_send uuid;
  v_label text := case p_kind when 'booked_unconfirmed' then 'booked, not confirmed' when 'not_booked' then 'contacted, not booked' end;
  v_subject text := left(trim(coalesce(p_subject, '')), 200);
  v_message text := left(trim(replace(coalesce(p_message, ''), E'\r', '')), 5000);
  v_line text;
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if v_label is null or v_subject = '' or v_message = '' then raise exception 'INVALID_INPUT'; end if;
  -- Locked, so a double click cannot queue two emails.
  select * into c from public.consultations where id = p_consultation_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  v_email := lower(trim(c.email));
  if v_email = '' then raise exception 'NO_EMAIL'; end if;
  -- The sender skips people who opted out; say so instead of queueing an email that never goes.
  if exists (select 1 from public.marketing_preferences p where p.email = v_email and (p.unsubscribed_at is not null or not p.deadlines)) then
    raise exception 'UNSUBSCRIBED';
  end if;
  if exists (
    select 1 from public.marketing_sends s join public.marketing_campaigns m on m.id = s.campaign_id
    where s.consultation_id = c.id and m.segment ->> 'kind' = 'follow_up' and s.status in ('pending', 'sending')
  ) then
    raise exception 'ALREADY_QUEUED';
  end if;

  insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, blocks)
  select v_template, 'Follow-up · ' || c.full_name, v_subject, '', case p_kind when 'not_booked' then 'Your free consultation about studying in Malta' else 'Following up on your appointment' end, 'deadlines',
    jsonb_agg(
      case when trim(t.p) ~ '^https?://\S+$'
        then jsonb_build_object('id', 'b' || t.i, 'type', 'button', 'label', case p_kind when 'not_booked' then 'Book my free consultation' else 'Choose a day and time' end, 'href', trim(t.p))
        else jsonb_build_object('id', 't' || t.i, 'type', 'text', 'text', case when t.p like '📅%' then '**' || replace(t.p, E'\n', E'**\n**') || '**' else t.p end)
      end order by t.i)
  from regexp_split_to_table(v_message, E'\n{2,}') with ordinality as t(p, i);

  insert into public.marketing_campaigns (name, template_id, subject_a, topic, segment, scheduled_at, local_morning, status, recipients, created_by)
  values ('Follow-up · ' || c.full_name, v_template, v_subject, 'deadlines', jsonb_build_object('kind', 'follow_up', 'type', p_kind), now(), false, 'sending', 1, auth.uid())
  returning id into v_campaign;

  insert into public.marketing_sends (campaign_id, consultation_id, email, status, send_after)
  values (v_campaign, c.id, v_email, 'pending', now())
  returning id into v_send;

  -- In the comments (and so the comment history), with who sent it.
  v_line := '📨 Follow-up emailed (' || v_label || ')' || coalesce(' by ' || nullif(trim(p_sender), ''), '');
  update public.consultations
    set admin_notes = case when nullif(trim(admin_notes), '') is null then v_line else admin_notes || E'\n\n' || v_line end
    where id = c.id;
  return v_send;
end $$;
revoke all on function public.queue_follow_up_email(uuid, text, text, text, text) from public, anon;
grant execute on function public.queue_follow_up_email(uuid, text, text, text, text) to authenticated;
