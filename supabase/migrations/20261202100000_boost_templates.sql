-- Boosting: three rotating emails instead of repeating the same "Account invite".
-- Boosted leads get Boosting 1, then 2, then 3, then 1 again … (by how many emails they already got),
-- until they create an account, unsubscribe or reach the maximum. Edit them in Email marketing → Templates.
-- (Sending: supabase/functions/_shared/invite.ts → boostTemplateId; falls back to "account-invite".)
-- Safe to run more than once: existing templates are never overwritten.

insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, is_system, blocks) values
('boost-1', 'Boosting 1 — Welcome', '{name}, your Malta study plan starts here', '',
  'Create your free account in about two minutes.', 'news', true,
  '[{"id":"h1","type":"heading","text":"Welcome, {name}"},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/hero/malta-1600.webp","alt":"Valletta and the Grand Harbour, Malta","href":"{signup_link}"},
    {"id":"t1","type":"text","text":"Thank you for your interest in studying in Malta. Create your free Outreach Study account to keep your consultation, documents and next steps together in one secure place."},
    {"id":"b1","type":"button","label":"Create my free account","href":"{signup_link}"},
    {"id":"t2","type":"text","text":"It takes about two minutes. Questions? Just reply to this email and our team will help."}]'),
('boost-2', 'Boosting 2 — What you get', '{name}, here is what your free account gives you', '',
  'Free call, programmes and fees, and your documents in one place.', 'news', true,
  '[{"id":"h1","type":"heading","text":"Everything for Malta in one place"},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/hero/study-1408.webp","alt":"Student studying in a university library","href":"{signup_link}"},
    {"id":"t1","type":"text","text":"Hi {name}, with your free account you can:\n\n**Book a free call** with an adviser\n**Compare programmes and tuition fees** from our partner schools\n**Upload your documents** securely and follow your application"},
    {"id":"b1","type":"button","label":"Create my free account","href":"{signup_link}"},
    {"id":"t2","type":"text","text":"From English courses to Diploma, Bachelor''s and Master''s programmes, we help you choose what fits your profile."}]'),
('boost-3', 'Boosting 3 — Friendly reminder', '{name}, still thinking about Malta?', '',
  'Your free account is one click away.', 'news', true,
  '[{"id":"h1","type":"heading","text":"Your Malta plans are waiting"},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/hero/graduate-1680.webp","alt":"Graduates throwing their caps in the air","href":"{signup_link}"},
    {"id":"t1","type":"text","text":"Hi {name}, you have not created your account yet. It is free and takes two minutes, and it lets our team help you choose the right programme and intake."},
    {"id":"b1","type":"button","label":"Create my account now","href":"{signup_link}"},
    {"id":"t2","type":"text","text":"Not the right time? You can unsubscribe at the bottom of this email at any time."}]')
on conflict (id) do nothing;
