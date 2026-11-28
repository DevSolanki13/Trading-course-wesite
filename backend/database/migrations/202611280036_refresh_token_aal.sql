-- Persist verified MFA assurance level (aal1/aal2) across access-token refreshes.
alter table public.refresh_tokens
  add column if not exists aal text not null default 'aal1' check (aal in ('aal1', 'aal2'));
