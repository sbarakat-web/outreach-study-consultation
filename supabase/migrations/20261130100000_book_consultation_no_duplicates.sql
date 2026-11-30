-- One lead per email: applying again with an email we already have updates that lead instead of creating a
-- duplicate (which also sent a second "New lead" alert). A "No longer interested" lead becomes New again.
-- School / Visa Process records (tracking.source = 'school_visa_process') are separate on purpose and never matched.
create or replace function public.book_consultation(
  p_full_name text,
  p_email text,
  p_whatsapp text,
  p_country text,
  p_age int,
  p_study_path text,
  p_english_level text,
  p_desired_course text,
  p_start_date text,
  p_budget text,
  p_visa_support text,
  p_preferred_contact_time text,
  p_message text,
  p_slot_id uuid,
  p_tracking jsonb default '{}'::jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_slot public.slots%rowtype;
begin
  if coalesce(trim(p_full_name), '') = '' or p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'INVALID_INPUT: name and a valid email are required';
  end if;

  if lower(coalesce(trim(p_country), '')) in ('pakistan', 'pk') then
    raise exception 'INELIGIBLE_COUNTRY: applications from Pakistan are not currently eligible';
  end if;

  -- Already applied: refresh the existing lead and return it.
  select id into v_id from public.consultations
  where email = lower(trim(p_email)) and coalesce(tracking->>'source', '') <> 'school_visa_process'
  order by created_at limit 1;
  if v_id is not null then
    update public.consultations set
      full_name = trim(p_full_name),
      whatsapp = coalesce(nullif(trim(p_whatsapp), ''), whatsapp),
      country = coalesce(nullif(trim(p_country), ''), country),
      study_path = coalesce(p_study_path, study_path),
      desired_course = coalesce(nullif(trim(p_desired_course), ''), desired_course),
      start_date = coalesce(p_start_date, start_date),
      message = coalesce(nullif(trim(p_message), ''), message),
      user_id = coalesce(user_id, auth.uid()),
      status = case when status = 'not_interested' then 'new' else status end,
      tracking = coalesce(tracking, '{}'::jsonb) || jsonb_build_object('reapplied_at', now()::text)
    where id = v_id;
    return v_id;
  end if;

  if p_slot_id is not null then
    select * into v_slot from public.slots where id = p_slot_id for update;
    if not found or v_slot.consultation_id is not null or v_slot.starts_at <= now() then
      raise exception 'SLOT_TAKEN';
    end if;
  end if;

  insert into public.consultations (
    user_id, full_name, email, whatsapp, country, age, study_path, english_level,
    desired_course, start_date, budget, visa_support, preferred_contact_time,
    message, status, tracking
  ) values (
    auth.uid(), trim(p_full_name), lower(trim(p_email)), nullif(trim(p_whatsapp), ''),
    nullif(trim(p_country), ''), p_age, p_study_path, p_english_level,
    nullif(trim(p_desired_course), ''), p_start_date, p_budget, p_visa_support,
    p_preferred_contact_time, nullif(trim(p_message), ''),
    case when p_slot_id is null then 'new' else 'consultation_booked' end,
    coalesce(p_tracking, '{}'::jsonb)
  )
  returning id into v_id;

  if p_slot_id is not null then
    update public.slots set consultation_id = v_id where id = p_slot_id;
  end if;

  return v_id;
end $$;
revoke all on function public.book_consultation from public;
grant execute on function public.book_consultation to anon, authenticated;
