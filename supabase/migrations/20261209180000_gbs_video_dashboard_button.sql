-- "Instagram video — GBS Malta": the "Get my free consultation" button opens the candidate's dashboard
-- (signed in already → straight in; otherwise sign in with an email code, no new account needed).
-- Only changes that button, and only while it still points to the sign-up page. Safe to run more than once.
update public.marketing_email_templates t
  set blocks = (
        select jsonb_agg(case when b ->> 'id' = 'b2' and b ->> 'href' = '{signup_link}' then b || '{"href":"{dashboard_link}"}'::jsonb else b end order by i)
        from jsonb_array_elements(t.blocks) with ordinality as x(b, i)
      ),
      updated_at = now()
  where t.id = 'gbs-malta-video' and t.blocks @> '[{"id":"b2","href":"{signup_link}"}]'::jsonb;
