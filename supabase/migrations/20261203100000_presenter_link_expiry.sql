-- One-click session links in the "session confirmed" team email (/go#k=…&c=…) expire 3 days after the call.
-- Personal links (e.g. /loginnikki) keep expires_at null and never expire.
alter table public.presenter_links add column if not exists expires_at timestamptz;
