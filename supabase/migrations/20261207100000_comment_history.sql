-- Comment history: every change to a lead's comment (consultations.admin_notes) is kept with who and when.
-- A trigger records it, so edits from the table, the lead pop-up, online sessions and School / Visa are all included.
-- Safe to run more than once.
create table if not exists public.comment_history (
  id bigint generated always as identity primary key,
  consultation_id uuid not null references public.consultations (id) on delete cascade,
  old_text text,
  new_text text,
  changed_by text, -- sign-in email; null when the system changed it
  changed_at timestamptz not null default now(),
  before_history boolean not null default false -- comment that already existed; its real date is unknown
);
create index if not exists comment_history_lead_idx on public.comment_history (consultation_id, id desc);

-- Staff read only: nobody can add, edit or remove history from the app.
alter table public.comment_history enable row level security;
revoke all on public.comment_history from anon, authenticated;
grant select on public.comment_history to authenticated;
drop policy if exists "comment_history: admins read" on public.comment_history;
create policy "comment_history: admins read" on public.comment_history
  for select to authenticated using (public.is_admin());

create or replace function public.log_comment_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old text := case when tg_op = 'UPDATE' then nullif(trim(old.admin_notes), '') end;
  v_new text := nullif(trim(new.admin_notes), '');
begin
  if v_old is distinct from v_new then
    insert into public.comment_history (consultation_id, old_text, new_text, changed_by)
    values (new.id, v_old, v_new, public.my_email());
  end if;
  return null;
end $$;
revoke all on function public.log_comment_change() from public, anon, authenticated;

-- Comments written before today become the first entry.
insert into public.comment_history (consultation_id, new_text, before_history)
select c.id, trim(c.admin_notes), true
from public.consultations c
where nullif(trim(c.admin_notes), '') is not null
  and not exists (select 1 from public.comment_history h where h.consultation_id = c.id);

drop trigger if exists consultations_comment_history on public.consultations;
create trigger consultations_comment_history
  after insert or update of admin_notes on public.consultations
  for each row execute function public.log_comment_change();
