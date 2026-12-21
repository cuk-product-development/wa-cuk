create table if not exists public.wa_session_storage (
  pathname text primary key,
  content text not null,
  etag text not null
);

alter table public.wa_session_storage enable row level security;

revoke all on table public.wa_session_storage from public, anon, authenticated;
grant select, insert, update, delete on table public.wa_session_storage to service_role;
