-- Standalone authentication credentials and refresh token store for VPS PostgreSQL.
create table public.auth_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  password_hash text,
  google_sub text unique,
  totp_secret_encrypted text,
  totp_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id uuid not null,
  token_hash text not null unique check (length(token_hash) = 64),
  family_id uuid not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  replaced_by_hash text,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index refresh_tokens_user_idx on public.refresh_tokens(user_id);
create index refresh_tokens_family_idx on public.refresh_tokens(family_id);
create index refresh_tokens_session_idx on public.refresh_tokens(auth_session_id);
create index refresh_tokens_expiry_idx on public.refresh_tokens(expires_at);

alter table public.auth_credentials enable row level security;
alter table public.refresh_tokens enable row level security;

revoke all on public.auth_credentials, public.refresh_tokens from public, anon, authenticated, service_role;
grant all on public.auth_credentials, public.refresh_tokens to service_role;
