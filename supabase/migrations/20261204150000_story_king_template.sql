-- Email marketing → Templates: "Student story — King (Instagram reel)".
-- The reel cover image and the "Watch" button both open the Instagram reel: replace the
-- https://www.instagram.com/outreachstudy/ link with the reel's own link in the editor,
-- and swap the cover for your own image (Image block → choose / upload).
-- Header and footer are added automatically, like every marketing email.
-- Safe to run more than once: an existing template is never overwritten.

insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, is_system, blocks) values
('story-king', 'Student story — King (Instagram reel)', '{name}, meet King: a new chapter at 51 in Malta', '',
  'Why a 51-year-old student from India chose Malta for his MBA in Entrepreneurship.', 'news', false,
  '[{"id":"t1","type":"text","text":"Hi {name},\n\nWe wanted to follow up and share an inspiring story that might interest you."},
    {"id":"h1","type":"heading","text":"Meet King, 51, from India"},
    {"id":"t2","type":"text","text":"King chose Malta to pursue an **MBA in Entrepreneurship** and start a new chapter in his life.\n\nDiscover why he chose Malta and what makes it an attractive destination for international students."},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/email/reel-king.jpg","alt":"Watch King''s story on Instagram","href":"https://www.instagram.com/outreachstudy/"},
    {"id":"b1","type":"button","label":"▶ Watch King''s story on Instagram","href":"https://www.instagram.com/outreachstudy/"},
    {"id":"d1","type":"divider"},
    {"id":"h2","type":"heading","text":"Have you ever considered studying in Malta?"},
    {"id":"t3","type":"text","text":"At Outreach Recruitment, we also help international students explore study opportunities, choose the right course and navigate the application process.\n\nWhether you''re looking to develop your skills or explore new opportunities, we''re here to guide you."},
    {"id":"b2","type":"button","label":"Explore Study in Malta Opportunities →","href":"https://consultation.outreachstudy.eu/study-in-malta"},
    {"id":"t4","type":"text","text":"**It''s never too late to start a new chapter!**"},
    {"id":"t5","type":"text","text":"Best regards,\n**Outreach Recruitment Team**"}]')
on conflict (id) do nothing;
