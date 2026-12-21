create table if not exists public.wa_session_storage (
  pathname text primary key,
  content text not null,
  etag text not null
);

alter table public.wa_session_storage enable row level security;

revoke all on table public.wa_session_storage from public, anon, authenticated;
grant select, insert, update, delete on table public.wa_session_storage to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'wa-wwebjs-auth',
  'wa-wwebjs-auth',
  false,
  52428800,
  array['application/zip']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
