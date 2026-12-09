-- Email template "Instagram video — GBS Malta": short email built around the Instagram video
-- (cover image with a play button + "Watch the video" button, both open the post).
-- Use it in Email marketing → Campaigns; edit it in Templates. Safe to run more than once (never overwrites).
insert into public.marketing_email_templates (id, name, subject, body, preheader, topic, is_system, blocks) values
('gbs-malta-video', 'Instagram video — GBS Malta', '🇲🇹 {name}, your future starts in Malta', '',
  'Watch the video: affordable fees, up to 70% tax credit and work up to 20 hours a week.', 'news', false,
  '[{"id":"h1","type":"heading","text":"Your future starts in Malta! 🇲🇹"},
    {"id":"t1","type":"text","text":"Hi {name}, looking to study abroad, gain an international qualification and take your career to the next level? Watch our short video:"},
    {"id":"i1","type":"image","url":"https://consultation.outreachstudy.eu/email/gbs-malta-video.jpg","alt":"▶ Watch the video: study at GBS Malta","href":"https://www.instagram.com/p/DguNQyThpgL/"},
    {"id":"b1","type":"button","label":"▶ Watch the video","href":"https://www.instagram.com/p/DguNQyThpgL/"},
    {"id":"d1","type":"divider"},
    {"id":"t2","type":"text","text":"Discover exciting opportunities at **GBS Malta**:\n\n🎓 Affordable tuition fees\n💰 Potential tax credit of up to 70% through the Get Qualified Scheme\n💼 Opportunity to work up to 20 hours per week\n🌍 International learning environment\n🚀 Build your future career in Europe"},
    {"id":"t3","type":"text","text":"Let **Outreach Recruitment** guide you through your international education journey, from application to enrolment."},
    {"id":"b2","type":"button","label":"Get my free consultation","href":"{dashboard_link}"}]')
on conflict (id) do nothing;
