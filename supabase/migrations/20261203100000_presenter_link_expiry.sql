-- "Session confirmed" team email (Nikolai + Soufiane), sent by send-reminders for every confirmed call.
-- One-click session links (/go#k=…&c=…) expire 3 days after the call; personal links (/loginnikki) keep null.
alter table public.presenter_links add column if not exists expires_at timestamptz;
-- The call time the team email was last sent for (sent again if the call moves).
alter table public.consultations add column if not exists team_alert_for timestamptz;
