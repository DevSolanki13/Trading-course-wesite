# VPS-Only Migration & Deployment Plan (Local PostgreSQL, Zero Supabase)

This plan covers migrating the entire application from Supabase Cloud + Vercel assumptions to a self-contained **VPS + Local PostgreSQL** setup with all codebase edge cases addressed.

---

## Phase 1: Database & Schema Migration (Off Supabase `auth` Schema)

- [ ] Provision an isolated PostgreSQL database (`academy_db`) and dedicated non-superuser role (`academy_user`) on the VPS alongside existing databases _(manual on VPS)_.
- [ ] Enable `pgcrypto` extension and restrict `pg_hba.conf` to `127.0.0.1` / Unix socket _(manual on VPS)_.
- [x] Add `public.auth_credentials` table (`user_id`, `password_hash` via `bcryptjs`, `google_sub` unique, `totp_secret_encrypted`, `totp_enabled`, `updated_at`) paired with standalone `auth.users` in `202611280035_standalone_auth.sql`.
- [x] Add `public.refresh_tokens` table with `token_hash` (SHA-256), `family_id`, `expires_at`, `used_at`, `replaced_by_hash`, and `revoked_at` in `202611280035_standalone_auth.sql`.
- [x] Confirm fresh-database path (site not live yet — no Supabase user/order export required).
- [x] Bootstrap standalone `auth` schema (`auth.users`, `auth.sessions`, `auth.uid()`, `auth.jwt()`, roles `anon`/`authenticated`/`service_role`) via `backend/database/standalone-bootstrap.mjs` so all 35 migrations run unchanged on plain VPS PostgreSQL.
- [x] Update `backend/scripts/migrate.mjs`, `backend/scripts/database-target.mjs`, `backend/scripts/preflight.mjs`, and `backend/config/environment.ts` so they support standalone VPS `DATABASE_URL` without requiring `.vercel/project.json`, `PROJECT_STAGE=staging`, or `*.supabase.co` hostnames.

---

## Phase 2: Replace Supabase Client with `pg.Pool`

- [x] Move `pg`, `@types/pg`, and `otpauth` from `devDependencies` to `dependencies` in `package.json`.
- [x] Remove `@supabase/ssr` and `@supabase/supabase-js` from `package.json` and delete `backend/database/supabase.ts`.
- [x] Implement `backend/database/postgres.ts` with a singleton `pg.Pool` (`max: 25`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 5000`, `statement_timeout: 10000`) and parameterized `createPgAdminClient()` query/RPC adapter.
- [x] Migrate all backend modules importing `database/supabase` to `pg.Pool` (`backend/database/postgres.ts`).

---

## Phase 3: Custom DB Auth, Refresh Token Rotation & Google OAuth

- [x] Implement JWT `access_token` (`mm_access`, 15-min TTL, HS256 signed with `AUTH_JWT_SECRET`) + opaque `refresh_token` (`mm_refresh`, stored SHA-256 hashed in `public.refresh_tokens` with `aal` persistence via `202611280036_refresh_token_aal.sql`), both set in HttpOnly cookies via `cookiePolicy(remember)` (`backend/auth/standalone.ts`).
- [x] Update `backend/auth/session.ts` (`identity()`, `admitted()`, `privileged()`, `admission()`) and `backend/auth/email.ts` / `backend/auth/http.ts` to verify JWT + `public.device_sessions` against `pg.Pool` and rotate expired access tokens.
- [x] Handle concurrent tab refresh race conditions: lock the `refresh_tokens` row (`FOR UPDATE`) during rotation and allow a 5-second grace window before revoking an entire `family_id` on replay.
- [x] Update `proxy.ts` to check `mm_access` / `mm_refresh` cookies locally instead of `sb-` cookies and `@supabase/ssr`, keeping `contentSecurityPolicy` nonces and `?code=` OAuth forwarding intact.
- [x] Update `backend/handlers/auth.ts`:
  - [x] Replace `signInWithPassword`, `createUser`, `updateUser` with `bcryptjs` password verification/hashing against `public.auth_credentials`.
  - [x] Replace `generateLink` / `verifyOtp` with signed/hashed one-time tokens in `auth_email_actions` delivered via Resend / Gmail SMTP (`backend/auth/email.ts`).
  - [x] Replace `signInWithOAuth`, `exchangeCodeForSession`, and the `/auth/v1/settings` probe with direct Google OAuth 2.0 + PKCE using `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` (only linking existing accounts when Google `email_verified === true`).
  - [x] Replace `auth.mfa.*` with `otpauth` TOTP verification, `qrcode`, and encrypted `totp_secret_encrypted` storage in `public.auth_credentials`.

---

## Phase 4: Fix Critical VPS Code Traps

- [x] **Rate limiter IP bug (`backend/auth/http.ts`):** Replace `process.env.VERCEL ? x-vercel-forwarded-for : "local"` with `x-real-ip` (set by Nginx `$remote_addr`) -> `x-forwarded-for` so all VPS visitors do not share a single `"local"` rate-limit bucket; replace `SUPABASE_SERVICE_ROLE_KEY` HMAC key with `RATE_LIMIT_SECRET` / `AUTH_JWT_SECRET`.
- [x] **Operations worker gate (`backend/operations/policy.ts`):** Allow `PROJECT_STAGE === "production"` and `"vps"` in `operationsEnabled()` (while keeping `CRON_SECRET` >= 32 chars required) so `/api/operations/run` does not 404 in production.
- [x] **Demo/mock fallbacks (`backend/purchase/mode.ts`, `next.config.ts`, `.env.example`):** Explicitly set `LOCAL_DEMO=false`, `ALLOW_MOCK_PAYMENTS=false`, `ALLOW_TEST_PAYMENTS=false`, default both flags to `"false"` in `next.config.ts` when `NODE_ENV === "production"`, and ensure `localDemoEnabled()` refuses `DB_MODE=postgres` and `PROJECT_STAGE=vps`.
- [x] **Admin secret key (`backend/handlers/auth.ts`):** Enforce `ADMIN_SECRET_KEY` >= 16 characters (and reject sample keys) in `NODE_ENV=production`, `PROJECT_STAGE=production`, and `PROJECT_STAGE=vps`.
- [x] **Origin enforcement (`backend/auth/http.ts`):** Lock `appOrigin()` to `NEXT_PUBLIC_APP_URL` when configured so spoofed `x-forwarded-host` / `host` headers cannot poison OAuth or email links.
- [x] **Multi-process cache consistency:** Run a single Next.js instance on VPS via `deploy/ecosystem.config.cjs` (`instances: 1`, `exec_mode: "fork"`).

---

## Phase 5: VPS Infrastructure, Proxy, Crons & Backups

- [x] Provide PM2 single-instance config (`deploy/ecosystem.config.cjs`) running `next start --hostname 127.0.0.1 --port 3000`.
- [x] Provide Nginx reverse proxy template (`deploy/nginx.conf`) setting `Host`, `X-Real-IP $remote_addr`, `X-Forwarded-Proto $scheme`, and `client_max_body_size 5m`.
- [x] Provide automated Ubuntu VPS bootstrap (`deploy/setup-vps.sh`), compressed DB backup (`deploy/backup-db.sh`), nightly cleanup SQL (`deploy/cleanup-db.sql`), and friend-ready deployment guide (`docs/VPS-DEPLOYMENT-GUIDE.md`).
- [x] Update operational scripts (`bootstrap-admin.mjs`, `verify-database.mjs`, `send-notifications.mjs`, `operations-check.mjs`) to run on standalone PostgreSQL without `@supabase/supabase-js`.
- [ ] Run `deploy/setup-vps.sh`, `certbot`, cron jobs, and external dashboard updates (DNS, Google OAuth, Razorpay webhook, VdoCipher) on the live VPS _(done during server cutover)_.

---

## Phase 6: Pre-Launch Verification & Cutover

- [x] Verify `npm run check`, `npm run format:check`, `npm run test:unit`, `npm run db:migrate -- --apply`, `npm run db:verify`, `npm run ops:check`, and production build locally against standalone PostgreSQL.
- [ ] Run smoke tests on VPS staging/live domain after deployment (signup, Google OAuth, Admin MFA, checkout/PDF/email receipt, VdoCipher playback, `/api/operations/run` cron) and switch DNS `A` record _(done by VPS deployer)_.
