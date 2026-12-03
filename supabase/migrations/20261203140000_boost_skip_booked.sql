-- Boosting: never email someone who already applied or booked a consultation (form, admin, or the Google
-- booking page, which creates no account). They are marked "booked" and stop: when the sheet is read, before
-- each requeue, and the moment their lead is created (trigger), so even a queued email is cancelled.

alter table public.marketing_contacts drop constraint if exists marketing_contacts_status_check;
alter table public.marketing_contacts add constraint marketing_contacts_status_check
  check (status in ('draft', 'queued', 'sending', 'sent', 'opened', 'clicked', 'account_created', 'booked', 'unsubscribed', 'failed', 'cancelled'));

-- Stop every boosted contact who has a lead / booking.
create or replace function public.boost_stop_booked()
returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.marketing_contacts m
    set status = 'booked', scheduled_at = null, next_follow_up_at = null
    where m.boost and m.status in ('draft', 'queued', 'sent', 'opened', 'clicked', 'failed')
      and exists (select 1 from public.consultations c where lower(c.email) = m.email);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.boost_stop_booked() from public, anon, authenticated;

-- The moment a lead is created (or its email changes): stop boosting that email.
create or replace function public.boost_stop_on_lead()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.marketing_contacts m
    set status = 'booked', scheduled_at = null, next_follow_up_at = null
    where m.boost and m.email = lower(new.email) and m.status in ('draft', 'queued', 'sent', 'opened', 'clicked', 'failed');
  return new;
end $$;
revoke all on function public.boost_stop_on_lead() from public, anon, authenticated;
drop trigger if exists boost_stop_on_lead on public.consultations;
create trigger boost_stop_on_lead after insert or update of email on public.consultations
  for each row execute function public.boost_stop_on_lead();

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
  v_booked int := 0;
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
    elsif exists (select 1 from public.consultations c where lower(c.email) = r.email) then
      v_booked := v_booked + 1;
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
  return jsonb_build_object('added', v_added, 'already', v_known, 'has_account', v_account, 'booked', v_booked, 'invalid', v_invalid);
end $$;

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

  -- Anyone who applied or booked (form, admin, Google booking page) is stopped too.
  perform public.boost_stop_booked();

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
        last_sync_result = format('%s new lead(s) added · %s already in the list · %s already have an account · %s already booked', v_result ->> 'added', v_result ->> 'already', v_result ->> 'has_account', coalesce(v_result ->> 'booked', '0'))
    where id;
  return v_result;
end $$;

-- Stop everyone who already booked, right now.
select public.boost_stop_booked();
