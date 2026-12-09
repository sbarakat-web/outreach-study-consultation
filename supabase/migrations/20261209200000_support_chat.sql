-- Support chat between candidates (dashboard pop-up) and the team (Admin → Support).
-- One conversation per lead; messages are written only through the functions below. When the team replies,
-- the candidate also gets an email (at most one every 30 minutes) via the every-minute sender, so no edge
-- function deploy is needed. Safe to run more than once.

create table if not exists public.support_threads (
  id uuid primary key default gen_random_uuid(),
  consultation_id uuid not null unique references public.consultations(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'closed')),
  last_message text,
  last_sender text check (last_sender in ('candidate', 'admin')),
  last_message_at timestamptz,
  unread_admin int not null default 0,
  unread_candidate int not null default 0,
  candidate_emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists support_threads_last_idx on public.support_threads (last_message_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads(id) on delete cascade,
  sender text not null check (sender in ('candidate', 'admin')),
  author_name text,
  author_email text,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_thread_idx on public.support_messages (thread_id, created_at);

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;

create or replace function public.owns_support_thread(p_thread uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.support_threads t join public.consultations c on c.id = t.consultation_id
    where t.id = p_thread and c.user_id = auth.uid()
  )
$$;

drop policy if exists "support_threads: read" on public.support_threads;
create policy "support_threads: read" on public.support_threads for select to authenticated
  using (public.is_admin() or exists (select 1 from public.consultations c where c.id = consultation_id and c.user_id = auth.uid()));
drop policy if exists "support_messages: read" on public.support_messages;
create policy "support_messages: read" on public.support_messages for select to authenticated
  using (public.is_admin() or public.owns_support_thread(thread_id));

-- Live updates in the pop-up and the admin inbox.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'support_messages') then
      alter publication supabase_realtime add table public.support_messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'support_threads') then
      alter publication supabase_realtime add table public.support_threads;
    end if;
  end if;
end $$;

-- Candidate → team.
create or replace function public.support_send(p_consultation_id uuid, p_body text)
returns public.support_messages
language plpgsql security definer set search_path = '' as $$
declare
  c public.consultations;
  v_thread uuid;
  v_body text := left(trim(coalesce(p_body, '')), 4000);
  m public.support_messages;
begin
  if v_body = '' then raise exception 'EMPTY'; end if;
  select * into c from public.consultations where id = p_consultation_id and user_id = auth.uid();
  if not found then raise exception 'NOT_ALLOWED'; end if;
  insert into public.support_threads (consultation_id) values (c.id)
    on conflict (consultation_id) do update set status = 'open'
    returning id into v_thread;
  insert into public.support_messages (thread_id, sender, author_name, author_email, body)
    values (v_thread, 'candidate', c.full_name, lower(c.email), v_body) returning * into m;
  update public.support_threads
    set last_message = left(v_body, 200), last_sender = 'candidate', last_message_at = m.created_at,
        unread_admin = unread_admin + 1, unread_candidate = 0, status = 'open'
    where id = v_thread;
  return m;
end $$;
revoke all on function public.support_send(uuid, text) from public, anon;
grant execute on function public.support_send(uuid, text) to authenticated;

-- Team → candidate (+ an email when they haven't had one in the last 30 minutes).
create or replace function public.support_reply(p_thread uuid, p_body text)
returns public.support_messages
language plpgsql security definer set search_path = '' as $$
declare
  t public.support_threads;
  c public.consultations;
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_name text;
  v_body text := left(trim(coalesce(p_body, '')), 4000);
  v_to text;
  v_template text;
  v_campaign uuid;
  m public.support_messages;
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if v_body = '' then raise exception 'EMPTY'; end if;
  select * into t from public.support_threads where id = p_thread for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into c from public.consultations where id = t.consultation_id;
  v_name := case v_email
    when 'sbarakat@outreachrecruitment.net' then 'Soufiane'
    when 'jsalinas@outreachrecruitment.net' then 'Jeraldin'
    when 'ncalleja@outreachrecruitment.net' then 'Nikolai'
    else coalesce((select split_part(trim(p.display_name), ' ', 1) from public.staff_profiles p where p.email = v_email and nullif(trim(p.display_name), '') is not null), 'Outreach team')
  end;
  insert into public.support_messages (thread_id, sender, author_name, author_email, body)
    values (t.id, 'admin', v_name, v_email, v_body) returning * into m;
  update public.support_threads
    set last_message = left(v_body, 200), last_sender = 'admin', last_message_at = m.created_at,
        unread_candidate = unread_candidate + 1, unread_admin = 0
    where id = t.id;

  v_to := lower(trim(coalesce(c.email, '')));
  if v_to <> '' and (t.candidate_emailed_at is null or t.candidate_emailed_at < now() - interval '30 minutes')
     and not exists (select 1 from public.marketing_preferences p where p.email = v_to and (p.unsubscribed_at is not null or not p.deadlines)) then
    v_template := 'reminder-support-' || gen_random_uuid(); -- "reminder-…" ids are hidden from the Templates tab
    insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, blocks)
    values (v_template, 'Support reply · ' || c.full_name, '{name}, you have a new message from Outreach', '', left(v_body, 90), 'deadlines',
      jsonb_build_array(
        jsonb_build_object('id', 't1', 'type', 'text', 'text', 'Hi {name}, ' || v_name || ' from Outreach replied to your message:'),
        jsonb_build_object('id', 'q1', 'type', 'quote', 'text', left(v_body, 1500), 'author', v_name || ' · Outreach'),
        jsonb_build_object('id', 'b1', 'type', 'button', 'label', 'Reply in my dashboard', 'href', '{dashboard_link}'),
        jsonb_build_object('id', 't2', 'type', 'text', 'text', 'Open your dashboard and tap the chat button at the bottom right to continue the conversation.')));
    insert into public.marketing_campaigns (name, template_id, subject_a, topic, segment, scheduled_at, local_morning, status, recipients, created_by)
    values ('Support reply · ' || c.full_name, v_template, '{name}, you have a new message from Outreach', 'deadlines', jsonb_build_object('kind', 'support'), now(), false, 'sending', 1, auth.uid())
    returning id into v_campaign;
    -- Sent 2 minutes later, and only if they haven't read it in the dashboard by then (see support_mark_read).
    insert into public.marketing_sends (campaign_id, consultation_id, email, status, send_after)
    values (v_campaign, c.id, v_to, 'pending', now() + interval '2 minutes');
    update public.support_threads set candidate_emailed_at = now() where id = t.id;
  end if;
  return m;
end $$;
revoke all on function public.support_reply(uuid, text) from public, anon;
grant execute on function public.support_reply(uuid, text) to authenticated;

-- Read: the team (admin inbox) or the candidate (pop-up). A candidate reading the reply in the dashboard
-- cancels the email that was about to tell them about it.
create or replace function public.support_mark_read(p_thread uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() then
    update public.support_threads set unread_admin = 0 where id = p_thread and unread_admin <> 0;
  elsif public.owns_support_thread(p_thread) then
    update public.support_threads set unread_candidate = 0 where id = p_thread and unread_candidate <> 0;
    update public.marketing_sends s set status = 'cancelled'
      from public.marketing_campaigns m, public.support_threads t
      where t.id = p_thread and s.consultation_id = t.consultation_id and m.id = s.campaign_id
        and m.segment ->> 'kind' = 'support' and s.status = 'pending';
  end if;
end $$;
revoke all on function public.support_mark_read(uuid) from public, anon;
grant execute on function public.support_mark_read(uuid) to authenticated;

create or replace function public.support_set_status(p_thread uuid, p_status text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  if p_status not in ('open', 'closed') then raise exception 'INVALID_INPUT'; end if;
  update public.support_threads set status = p_status, unread_admin = case when p_status = 'closed' then 0 else unread_admin end where id = p_thread;
end $$;
revoke all on function public.support_set_status(uuid, text) from public, anon;
grant execute on function public.support_set_status(uuid, text) to authenticated;
