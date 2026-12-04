create table if not exists public.admin_passkey (
  id boolean primary key default true check (id),
  passkey_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.admin_passkey enable row level security;

revoke all on table public.admin_passkey from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_passkey to service_role;
