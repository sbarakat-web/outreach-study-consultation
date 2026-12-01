-- Boosting (Admin → Email marketing → Boosting).
-- New leads in a linked Google Sheet get the "Account invite" email automatically, then again every
-- few days (default 3) until they create an account, unsubscribe or reach the maximum number of emails.
-- Sending reuses the existing invitation queue (process-marketing-followups, every minute); the sheet is
-- read with pg_net every 15 minutes. Nothing needs to be deployed besides this SQL.

create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.marketing_contacts add column if not exists boost boolean not null default false;
create index if not exists marketing_contacts_boost_idx on public.marketing_contacts (last_sent_at) where boost;

create table if not exists public.boost_settings (
  id boolean primary key default true check (id),
  sheet_url text,
  active boolean not null default false,
  interval_days int not null default 3 check (interval_days between 1 and 30),
  max_sends int not null default 10 check (max_sends between 1 and 50),
  last_request_id bigint,
  last_sync_at timestamptz,
  last_sync_result text,
  updated_at timestamptz not null default now()
);
insert into public.boost_settings (id) values (true) on conflict (id) do nothing;
alter table public.boost_settings enable row level security;
drop policy if exists "boost settings: admins manage" on public.boost_settings;
create policy "boost settings: admins manage" on public.boost_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- All boosted contacts share one queue batch, so the queue sends them one per minute.
create or replace function public.boost_batch() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-00000000b005'::uuid $$;

-- Google Sheet link → CSV export of that tab (the sheet must be shared "Anyone with the link can view").
create or replace function public.boost_csv_url(p_url text)
returns text language plpgsql immutable as $$
declare
  v_id text := substring(p_url from '/spreadsheets/d/([a-zA-Z0-9_-]+)');
  v_gid text := coalesce(substring(p_url from '[#&?]gid=([0-9]+)'), '0');
begin
  if v_id is null then return null; end if;
  return 'https://docs.google.com/spreadsheets/d/' || v_id || '/gviz/tq?tqx=out:csv&headers=1&gid=' || v_gid;
end $$;

-- Cron (no signed-in user) or an admin may run the boost functions; nobody else.
create or replace function public.boost_guard() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'NOT_ALLOWED';
  end if;
end $$;

-- Add sheet rows [{full_name, email}] as boosted contacts. Existing contacts, people who already
-- have an account and unsubscribed emails are skipped.
create or replace function public.boost_import(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.boost_settings;
  r record;
  v_added int := 0;
  v_known int := 0;
  v_account int := 0;
  v_invalid int := 0;
begin
  perform public.boost_guard();
  select * into s from public.boost_settings where id;
  for r in
    select distinct on (lower(trim(x ->> 'email'))) lower(trim(x ->> 'email')) as email, trim(coalesce(x ->> 'full_name', '')) as name
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
    where coalesce(trim(x ->> 'email'), '') <> ''
  loop
    if r.email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      v_invalid := v_invalid + 1;
    elsif exists (select 1 from public.marketing_contacts m where m.email = r.email) then
      v_known := v_known + 1;
    elsif exists (select 1 from auth.users u where lower(u.email) = r.email) then
      v_account := v_account + 1;
    elsif exists (select 1 from public.marketing_preferences p where p.email = r.email and p.unsubscribed_at is not null) then
      v_known := v_known + 1;
    else
      insert into public.marketing_contacts (full_name, email, status, scheduled_at, batch_id, send_interval_minutes, boost, follow_up_count)
      values (
        coalesce(nullif(r.name, ''), split_part(r.email, '@', 1)),
        r.email,
        case when s.active then 'queued' else 'draft' end,
        case when s.active then now() end,
        public.boost_batch(),
        1,
        true,
        1 -- no separate 24h follow-up: boosting repeats every few days instead
      );
      v_added := v_added + 1;
    end if;
  end loop;
  return jsonb_build_object('added', v_added, 'already', v_known, 'has_account', v_account, 'invalid', v_invalid);
end $$;

-- Queue the next boost email for everyone due (and the first one for contacts added while paused).
create or replace function public.boost_requeue()
returns int
language plpgsql security definer set search_path = '' as $$
declare
  s public.boost_settings;
  n int;
begin
  perform public.boost_guard();
  select * into s from public.boost_settings where id;
  if not s.active then return 0; end if;

  -- Safety: anyone who has an account by now is stopped.
  update public.marketing_contacts m
    set status = 'account_created', account_created_at = coalesce(m.account_created_at, now()), scheduled_at = null
    where m.boost and m.status not in ('account_created', 'unsubscribed')
      and exists (select 1 from auth.users u where lower(u.email) = m.email);

  update public.marketing_contacts m
    set status = 'queued', scheduled_at = now(), batch_id = public.boost_batch(), follow_up_count = 1
    where m.boost
      and (
        m.status = 'draft'
        or (m.status in ('sent', 'opened', 'clicked')
            and m.last_sent_at <= now() - make_interval(days => s.interval_days)
            and m.send_count < s.max_sends)
      )
      and not exists (select 1 from public.marketing_preferences p where p.email = m.email and p.unsubscribed_at is not null);
  get diagnostics n = row_count;
  return n;
end $$;

-- Read the sheet: step 1 asks Google for the CSV, step 2 (a minute later) imports the answer.
create or replace function public.boost_sync_start()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.boost_settings;
  v_url text;
begin
  perform public.boost_guard();
  select * into s from public.boost_settings where id;
  v_url := public.boost_csv_url(s.sheet_url);
  if v_url is null then
    update public.boost_settings set last_sync_result = 'Add the Google Sheet link first.' where id;
    return;
  end if;
  update public.boost_settings set last_request_id = net.http_get(v_url, timeout_milliseconds => 20000) where id;
end $$;

create or replace function public.boost_csv_cells(p_line text)
returns text[] language sql immutable as $$
  select coalesce(array_agg(replace(m[1], '""', '"') order by ord), '{}')
  from regexp_matches(p_line, '"((?:[^"]|"")*)"', 'g') with ordinality as t(m, ord)
$$;

create or replace function public.boost_sync_finish()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.boost_settings;
  v_status int;
  v_body text;
  v_lines text[];
  v_head text[];
  v_cells text[];
  i_email int;
  i_name int;
  i_first int;
  i_last int;
  v_rows jsonb := '[]'::jsonb;
  v_result jsonb;
  v_msg text;
  k int;
begin
  perform public.boost_guard();
  select * into s from public.boost_settings where id;
  if s.last_request_id is null then return null; end if;
  select r.status_code, r.content into v_status, v_body from net._http_response r where r.id = s.last_request_id;
  if not found then return null; end if; -- still waiting for Google

  if v_status <> 200 or v_body is null or v_body ~* '^\s*<' then
    v_msg := 'Could not read the Google Sheet (status ' || coalesce(v_status::text, '?') || '). Share it as "Anyone with the link can view".';
    update public.boost_settings set last_request_id = null, last_sync_at = now(), last_sync_result = v_msg where id;
    return jsonb_build_object('error', v_msg);
  end if;

  v_lines := regexp_split_to_array(replace(v_body, E'\r', ''), E'\n');
  v_head := (select array_agg(lower(regexp_replace(h, '[^a-zA-Z]', '', 'g')) order by o) from unnest(public.boost_csv_cells(v_lines[1])) with ordinality as t(h, o));
  i_email := (select min(o) from unnest(v_head) with ordinality as t(h, o) where h like '%email%' or h = 'mail');
  i_name := (select min(o) from unnest(v_head) with ordinality as t(h, o) where h in ('name', 'fullname', 'candidate', 'candidatename', 'nom', 'studentname', 'leadname'));
  i_first := (select min(o) from unnest(v_head) with ordinality as t(h, o) where h in ('firstname', 'first', 'givenname', 'prenom'));
  i_last := (select min(o) from unnest(v_head) with ordinality as t(h, o) where h in ('lastname', 'last', 'surname', 'familyname'));
  if i_email is null then
    v_msg := 'No "Email" column found in the first row of the sheet.';
    update public.boost_settings set last_request_id = null, last_sync_at = now(), last_sync_result = v_msg where id;
    return jsonb_build_object('error', v_msg);
  end if;

  for k in 2 .. coalesce(array_length(v_lines, 1), 1) loop
    continue when trim(coalesce(v_lines[k], '')) = '';
    v_cells := public.boost_csv_cells(v_lines[k]);
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'email', v_cells[i_email],
      'full_name', coalesce(nullif(trim(v_cells[i_name]), ''), trim(concat_ws(' ', v_cells[i_first], v_cells[i_last])))
    ));
  end loop;

  v_result := public.boost_import(v_rows);
  update public.boost_settings
    set last_request_id = null,
        last_sync_at = now(),
        last_sync_result = format('%s new lead(s) added · %s already in the list · %s already have an account', v_result ->> 'added', v_result ->> 'already', v_result ->> 'has_account')
    where id;
  return v_result;
end $$;

-- Cron runs the sync only while Boosting is switched on.
create or replace function public.boost_cron_sync() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.boost_settings where id and active and sheet_url is not null) then
    perform public.boost_sync_start();
  end if;
end $$;

revoke all on function public.boost_guard() from public, anon;
revoke all on function public.boost_import(jsonb) from public, anon;
revoke all on function public.boost_requeue() from public, anon;
revoke all on function public.boost_sync_start() from public, anon;
revoke all on function public.boost_sync_finish() from public, anon;
revoke all on function public.boost_cron_sync() from public, anon, authenticated;
grant execute on function public.boost_guard() to authenticated;
grant execute on function public.boost_import(jsonb) to authenticated;
grant execute on function public.boost_requeue() to authenticated;
grant execute on function public.boost_sync_start() to authenticated;
grant execute on function public.boost_sync_finish() to authenticated;

select cron.schedule('boost-sync-start', '*/15 * * * *', $$ select public.boost_cron_sync() $$);
select cron.schedule('boost-sync-finish', '2-59/15 * * * *', $$ select public.boost_sync_finish() $$);
select cron.schedule('boost-requeue', '*/30 * * * *', $$ select public.boost_requeue() $$);
