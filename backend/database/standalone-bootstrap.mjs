/**
 * Idempotent bootstrap for standalone PostgreSQL (VPS or disposable test DB).
 * Allows all migrations written for Supabase's `auth` schema and roles to run
 * cleanly on plain PostgreSQL without touching Supabase Cloud.
 */
export const STANDALONE_BOOTSTRAP_STATEMENTS = [
  `do $$ begin
     if not exists (select 1 from pg_roles where rolname = 'anon') then
       create role anon;
     end if;
   end $$;`,
  `do $$ begin
     if not exists (select 1 from pg_roles where rolname = 'authenticated') then
       create role authenticated;
     end if;
   end $$;`,
  `do $$ begin
     if not exists (select 1 from pg_roles where rolname = 'service_role') then
       create role service_role bypassrls;
     end if;
   end $$;`,
  `create schema if not exists auth;`,
  `create table if not exists auth.users (
     id uuid primary key,
     email text,
     email_confirmed_at timestamptz,
     raw_user_meta_data jsonb not null default '{}'::jsonb
   );`,
  `create table if not exists auth.sessions (
     id uuid primary key,
     user_id uuid,
     created_at timestamptz default now(),
     not_after timestamptz
   );`,
  `create or replace function auth.uid() returns uuid
     language sql stable as $$
       select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
     $$;`,
  `create or replace function auth.jwt() returns jsonb
     language sql stable as $$
       select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
     $$;`,
  `grant usage on schema public, auth to anon, authenticated, service_role;`,
  `grant execute on function auth.uid(), auth.jwt() to anon, authenticated, service_role;`,
];

/**
 * Bootstraps `auth` schema and Supabase-compatible roles when running on a
 * plain PostgreSQL database where `auth.users` does not already exist.
 */
export async function bootstrapStandalonePostgres(executor) {
  const existing = await executor.query("select to_regclass('auth.users') as tbl");
  if (existing.rows?.[0]?.tbl) return false;
  for (const statement of STANDALONE_BOOTSTRAP_STATEMENTS) {
    await executor.query(statement);
  }
  return true;
}
