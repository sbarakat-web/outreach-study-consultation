-- Boosting email 1 ("Welcome"): new copy, the photo from the first Online Session slide, one CTA
-- (Book Your Free Consultation → {signup_link}, click-tracked, opens the consultation form).
update public.marketing_email_templates set
  name = 'Boosting 1 — Welcome',
  subject = '{name}, your future starts in Malta',
  preheader = 'Discover. Study. Succeed. Book your free consultation with our education advisors.',
  blocks = '[
    {"id":"h1","type":"heading","text":"Your Future Starts in Malta"},
    {"id":"t0","type":"text","text":"**Discover. Study. Succeed.**"},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/email/welcome-nikki.jpg","alt":"Outreach adviser with our education partners in Malta","href":"{signup_link}"},
    {"id":"t1","type":"text","text":"Hi {name},\n\nThank you for your interest in studying in Malta!\n\nAt **Outreach Recruitment – Study in Malta**, we believe that every successful academic journey starts with the right guidance. Our team is here to help you explore your opportunities and take the next step with confidence."},
    {"id":"t2","type":"text","text":"**Discover the benefits of our student platform**\n\n🎓 Explore available programmes and courses\n💶 Discover tuition fees and entry requirements\n📅 Book a free consultation with our education advisors\n📄 Receive guidance on applications and visa requirements\n📊 Manage and track your application in one place\n🤝 Get personalised support throughout your journey"},
    {"id":"b1","type":"button","label":"Book Your Free Consultation","href":"{signup_link}"},
    {"id":"t3","type":"text","text":"**Need help getting started?**\nOur team is ready to answer your questions and help you choose the right programme for your future.\n\nYour future starts with one step. Take it today!"},
    {"id":"t4","type":"text","text":"Best regards,\n**Outreach Recruitment – Study in Malta Team**"}
  ]'::jsonb,
  updated_at = now()
where id = 'boost-1';
