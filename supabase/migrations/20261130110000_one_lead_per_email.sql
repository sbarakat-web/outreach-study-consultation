-- One lead per email, enforced by the database. School / Visa Process records share the table on purpose
-- (they may use the same email as the lead), so they are left out of the rule.
drop index if exists public.consultations_one_per_email;
create unique index consultations_one_per_email on public.consultations (lower(email))
  where coalesce(tracking->>'source', '') <> 'school_visa_process';
