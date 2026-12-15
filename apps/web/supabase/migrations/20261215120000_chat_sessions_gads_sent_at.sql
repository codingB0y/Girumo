-- Stamp of the Google Ads conversion sent by the server for a qualified chat session (additive).
alter table public.chat_sessions add column if not exists gads_sent_at timestamptz;

comment on column public.chat_sessions.gads_sent_at is
  'When the server sent this session''s conversion to Google Ads (Data Manager API). Null = not sent.';
