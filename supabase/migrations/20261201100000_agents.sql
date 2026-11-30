-- Agents: partners who add their own students, upload the students' documents and follow their progress.
-- Admins add agents (Admin → Agents); the agent gets a welcome email (staff-welcome, role "agent")
-- and works in /agent. An agent sees only the students they added.

create table if not exists public.agents (
  email text primary key check (email = lower(email)),
  full_name text not null,
  company text,
  phone text,
  country text,
  active boolean not null default true,
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.agents enable row level security;

drop policy if exists "agents: admins manage" on public.agents;
create policy "agents: admins manage" on public.agents
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "agents: read own" on public.agents;
create policy "agents: read own" on public.agents
  for select to authenticated using (email = public.my_email());

create or replace function public.is_agent()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.agents a where a.email = public.my_email() and a.active)
$$;
grant execute on function public.is_agent() to authenticated;

-- Which agent added this student (null for everyone else).
alter table public.consultations
  add column if not exists agent_email text references public.agents (email) on update cascade on delete set null;
create index if not exists consultations_agent_email_idx on public.consultations (agent_email) where agent_email is not null;

create or replace function public.agent_owns(cid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_agent() and exists (
    select 1 from public.consultations c where c.id = cid and c.agent_email = public.my_email()
  )
$$;

-- Students: an agent reads only their own (changes go through admins).
drop policy if exists "consultations: agent reads own students" on public.consultations;
create policy "consultations: agent reads own students" on public.consultations
  for select to authenticated
  using (agent_email is not null and agent_email = public.my_email() and public.is_agent());

-- Documents: agents read and add files for their own students (delete: own uploads, existing policy).
drop policy if exists "documents: agent reads own students" on public.documents;
create policy "documents: agent reads own students" on public.documents
  for select to authenticated using (public.agent_owns(consultation_id));
drop policy if exists "documents: agent adds for own students" on public.documents;
create policy "documents: agent adds for own students" on public.documents
  for insert to authenticated
  with check (user_id = auth.uid() and public.agent_owns(consultation_id));

-- Files live at {user_id}/{consultation_id}/{file}; agents upload into their own folder (existing policy)
-- and may also open files their students uploaded themselves.
drop policy if exists "documents bucket: agent reads own students" on storage.objects;
create policy "documents bucket: agent reads own students" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents' and public.is_agent() and exists (
      select 1 from public.consultations c
      where c.id::text = (storage.foldername(name))[2] and c.agent_email = public.my_email()
    )
  );

-- An agent adds a student. One record per email: an existing lead is never duplicated or taken over.
create or replace function public.agent_add_student(
  p_full_name text,
  p_email text,
  p_country text,
  p_study_path text,
  p_course text,
  p_whatsapp text default null,
  p_note text default null,
  p_level text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me text := public.my_email();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_existing public.consultations;
  v_id uuid;
begin
  if not public.is_agent() then
    raise exception 'NOT_AGENT';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'NAME_REQUIRED';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'EMAIL_INVALID';
  end if;
  if coalesce(p_study_path, '') not in ('english', 'higher_education') then
    raise exception 'PROGRAMME_REQUIRED';
  end if;

  select * into v_existing from public.consultations c
  where lower(c.email) = v_email and coalesce(c.tracking ->> 'source', '') <> 'school_visa_process'
  order by c.created_at
  limit 1;
  if found then
    if v_existing.agent_email = v_me then
      raise exception 'ALREADY_YOURS';
    end if;
    raise exception 'ALREADY_REGISTERED';
  end if;

  insert into public.consultations (full_name, email, whatsapp, country, study_path, desired_course, message, status, agent_email, tracking)
  values (
    trim(p_full_name),
    v_email,
    nullif(trim(coalesce(p_whatsapp, '')), ''),
    nullif(trim(coalesce(p_country, '')), ''),
    p_study_path,
    nullif(trim(coalesce(p_course, '')), ''),
    nullif(trim(coalesce(p_note, '')), ''),
    'new',
    v_me,
    jsonb_strip_nulls(jsonb_build_object('source', 'agent', 'agent', v_me, 'level', nullif(trim(coalesce(p_level, '')), '')))
  )
  returning id into v_id;

  return v_id;
end $$;

revoke all on function public.agent_add_student from public;
grant execute on function public.agent_add_student to authenticated;
