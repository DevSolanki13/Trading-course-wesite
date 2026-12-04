---
title: Security, Concurrency, Settlement, and UX Remediation - Plan
type: fix
date: 2026-12-04
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
origin: docs/BRUTAL-QA-AUDIT-2026-12-04.md
---

# Security, Concurrency, Settlement, and UX Remediation - Plan

## Goal Capsule

- **Objective:** Close every critical authentication bypass, rate-limit spoofing hole, build-time environment lock, 500-user traffic drop/stall, payment settlement crash, dual-admin collision gap, and student/admin UX defect verified in `docs/BRUTAL-QA-AUDIT-2026-12-04.md` so live learners and concurrent staff experience secure, responsive, and trustworthy workflows.
- **Means:** Harden admin authentication and trusted-proxy rate limiting (`KTD1`, `KTD2`), resolve canonical origin and cookies from runtime server configuration (`KTD3`), offload password hashing to bounded Node worker threads (`KTD4`), repair Nginx header inheritance and upstream keepalive behind single-instance Next.js (`KTD5`), harden checkout/UPI SQL settlement and coupon propagation (`KTD6`), and fix dual-admin reload recovery, dirty tracking, accessible drawers, and Next.js security pinning (`KTD7`, `KTD8`, `KTD9`).
- **Authority hierarchy:** Product Contract requirements (`R1`–`R15`) govern externally observable behavior; Planning Contract decisions (`KTD1`–`KTD9`) govern implementation mechanisms within those constraints; existing unit suites (`tests/*.test.*`) and `backend/local/database.ts` migration immutability remain preserved unless explicitly extended by a unit.
- **Delivery profile:** One cohesive remediation pull request executed in three dependency-ordered waves across ten atomic units (foundations `U1`, `U3`, `U6`, `U8`, `U9`, dependent integrations `U2`, `U4`, `U5`, `U7`, and security upgrade/verification `U10`), leaving `main`/`academy_db` safe after every unit commit.
- **Stop conditions:** Zero known P0/P1 audit findings remain open, all existing checks plus newly added unit/SQL/browser tests pass, and Next.js runs on a patched `>= 16.4.6` release with zero security advisories.

---

## Product Contract

### Summary

This plan remediates all verified security, concurrency, settlement, and UI/UX defects identified in `docs/BRUTAL-QA-AUDIT-2026-12-04.md`. It replaces passwordless production admin access with email, password, secret-key, and HMAC step-up verification while restoring full working authentication on `/admin/login`. It isolates password hashing onto a bounded worker pool, repairs Nginx proxy headers and connection pooling for 500-user bursts, fixes checkout creation races and settlement SQL null crashes, surfaces clear coupon errors, and fixes dual-admin conflict recovery, editor status banners, drawer accessibility, mobile touch targets, and the pending Next.js security upgrade.

### Problem Frame

Live Playwright, penetration, and 500-user stress tests reported in `docs/BRUTAL-QA-AUDIT-2026-12-04.md` uncovered severe gaps behind an otherwise clean visual layout. Unthrottled admin-key endpoints allow unlimited brute-force guessing without HTTP `429` throttling, login throttling accepts spoofed `x-real-ip` headers, and Webpack compiles `NEXT_PUBLIC_APP_URL` as `"http://localhost:3000"` into server origin guards and cookie flags. Under 500 concurrent requests, pure-JS `bcryptjs` freezes the Node event loop for 5–7 seconds while an unbuffered Node listen queue drops a third of simultaneous connections (`ECONNREFUSED`). In commerce and admin workflows, concurrent checkout creation leaks `503` responses or null provider orders, missing snapshot fields crash `notification_outbox.body` on settlement, coupon errors hide behind a generic retry banner, and collaborative course editing lacks `409` reload recovery while displaying permanently misleading `"Unsaved changes"` and photo upload alerts.

### Requirements

**Authentication & Origin Security**

- R1. Rate-limit `verify-admin-key`, `admin-direct-login`, and staff password logins (`input.admin`) before checking secret keys or password hashes, and compare configured secret keys using fixed-length SHA-256 `timingSafeEqual`.
- R2. Disable passwordless `admin-direct-login` by default in production (gate strictly behind non-production runtime plus explicit opt-in flag), remove automatic `admin` role promotion and personal default email fallbacks, and serve Email + Password + Admin Secret Key authentication on `/admin/login` so all `admin` and `support` staff remain able to sign in cleanly.
- R3. Replace the literal `"1"` value in the `mm_admin_key_verified` step-up cookie with an HMAC-SHA256 token bound to `userId`, `sessionId`, and session expiration, verify it identically in privileged guards and session introspection, and clear it on non-admin sign-in.
- R4. Enforce independent IP/subnet throttling (`IPv4 /32` and normalized `IPv6 /64` with `::ffff:` IPv4-mapped unwrapping) alongside account-level throttling, and ignore client-supplied `x-real-ip` / `x-forwarded-for` headers unless `TRUSTED_PROXY=true` with Nginx overwriting headers at the edge.
- R5. Resolve canonical origin, secure cookie flags, payment origins, metadata URLs, and HSTS cleanly from runtime configuration rather than build-time inlined `NEXT_PUBLIC_APP_URL` literals, failing closed in production when canonical origin configuration is absent.

**Scalability & 500-User Concurrency**

- R6. Execute password hashing and verification off the Node event loop in a bounded worker pool that remains compatible with existing `$2b$` hashes in PostgreSQL and PGlite (`LOCAL_DEMO`), rejects excess overload with HTTP `503` + `Retry-After` instead of exhausting memory or timing out, and eliminates event-loop stalls on unrelated endpoints during login bursts.
- R7. Repair Nginx `location`-level header inheritance so `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto` always reach Next.js, add Nginx `upstream keepalive`, OS/socket backlog capacity, matching Next.js `--keepAliveTimeout`, HTTP `429` rate-limit status codes, and Nginx response caching for immutable `/api/course-thumbnails/` assets while keeping single-instance PM2 consistency for `unstable_cache`.

**Checkout, Coupons & Payment Settlement**

- R8. Serialize or coordinate concurrent `POST /api/purchase/create` requests per `(user, course)` so double-clicks and multi-tab submits either converge on the same ready order or return an accurate short retry signal (`409`), release failed Razorpay creation claims immediately so buyers can retry without a 2-minute lockout, and return HTTP `400` (`TOTAL_UNSUPPORTED`) when Shared UPI minimums are not met.
- R9. Prevent SQL `NULL` string-concatenation crashes in `notification_outbox.body` during course payment settlement (`purchase_settle`, invoked by webhook, verification, and `admin_upi_manual_approve`) and refund rejection (`refund_decide`) via a new forward-only timestamped SQL migration compatible with both PostgreSQL and PGlite.
- R10. Split coupon validation rejections into clear domain reasons and machine codes (`COUPON_INVALID`, `COUPON_EXPIRED`, `COUPON_COURSE_MISMATCH`, `COUPON_LIMIT_REACHED`, `COUPON_MISMATCH`, `COUPON_MIN_SUBTOTAL`) across SQL validation, repository error mapping, checkout API responses, and the checkout UI.

**Dual-Admin Collaboration, UI/UX & Platform Maintenance**

- R11. Give collaborating admins recovering from `409 STALE_RECORD` in `CourseEditor` a `"Reload latest version"` action that fetches fresh uncached course data and resets both controlled React state and uncontrolled `defaultValue` form inputs so subsequent saves never silently overwrite a peer admin's changes.
- R12. Make `CourseEditor` reflect genuine dirty state in its footer, clear the `"Device photo uploaded. Save changes to apply it."` banner except immediately after a new un-persisted device upload, avoid rendering a dead Save button on the Curriculum tab, show button feedback while opening a course in `CourseManager`, reduce stale cross-admin client caching while preserving existing cache/dedupe contracts, and show an `"Expired"` badge on past-expiry coupons in `CouponsPanel`.
- R13. Replace Supabase SQL Editor wording in `settings-panel.tsx` (and Vercel wording in `team-panel.tsx`) with accurate VPS/PostgreSQL migration instructions, and hide deferred Phase 3 refund-processing UI actions when disabled while keeping existing backend `503 PAYMENTS_DEFERRED` contracts working.
- R14. Confine keyboard focus and screen-reader visibility strictly away from closed `#admin-drawer` navigation using React 19 `inert` and `aria-hidden` plus delayed CSS `visibility: hidden` and focus restoration on backdrop dismissal, eliminate unnecessary guest `/api/auth/me` requests on initial page loads without breaking multi-tab auth synchronization, and enlarge mobile footer/header tap targets to `>= 40px` without overflowing `390px` viewports.
- R15. Upgrade Next.js (`next` and `eslint-config-next`) from `16.4.3` to a patched `>= 16.4.6` release to eliminate the 7 applicable npm security advisories cleanly.

### Success Criteria

- `verify-admin-key`, `admin-direct-login`, and staff password logins return HTTP `429 RATE_LIMITED` after exceeding allowed failure budgets, and spoofed `x-real-ip` headers without `TRUSTED_PROXY=true` cannot evade login throttling.
- Production `admin-direct-login` rejects requests by default (`403`/`404`) while staff sign in cleanly at `/admin/login` using Email + Password + Admin Secret Key + MFA step-up with an HMAC-signed cookie.
- A production `.next` bundle compiled with local `.env` enforces whatever `APP_URL` / runtime URL is set at `next start` for `sameOrigin()` and `Secure` cookies.
- Under a 500-request burst through Nginx -> Next.js -> PostgreSQL, connection drops (`ECONNREFUSED`) are `0`, `50` simultaneous bcrypt logins do not stall `/api/health` (`p95 < 150ms`), and legacy `$2b$` accounts verify and continue logging in cleanly.
- Concurrent `POST /api/purchase/create` calls never return `providerOrderId: null` or strand Razorpay claims on gateway failure, settlement succeeds even when legacy `course_snapshot` fields are empty, and bad/expired coupons display specific actionable errors.
- Two Playwright admins editing the same course recover cleanly from `409 STALE_RECORD` without silent overwrites, editor banners reflect true dirty/upload state, closed `#admin-drawer` elements are unreachable via `Tab`, guest `/` skips redundant `/api/auth/me` `401` calls, and `npm run check`, `npm run format:check`, `npm run test:unit`, and `npm run build` pass with zero security advisories from `next upgrade --agent=security` assessment.

### Scope Boundaries

- **In Scope:** Auth/security hardening, worker-thread password offloading, Nginx/PM2/HSTS runtime portability, SQL settlement & coupon migration, checkout concurrency guards, dual-admin UX/cache improvements, mobile drawer & tap-target accessibility, Next.js `16.4.6` security patch, and unit/integration/Playwright verification coverage.
- **Not In Scope / Non-Goals:**
  - Building automated Phase 3 Razorpay settlement reconciliation or automated email invoice resend pipelines (UI buttons stay hidden behind `providerActionsAvailable === false`, while backend `503 PAYMENTS_DEFERRED` stays aligned with `backend/scripts/verify-admin.mjs`).
  - Splitting Next.js into multi-instance PM2 cluster mode or introducing external Redis infrastructure (judged unnecessary because single-instance Next.js keeps `unstable_cache` / `revalidateTag` coherent without extra infra; revisiting requires Redis/shared cache only if SSR CPU saturates after bcrypt offloading).
  - Full live-merge diff editors comparing every field between two admins on `409 Conflict` (in favor of one-click `"Reload latest version"` with dirty confirmation, since conflicting concurrent course edits are rare and partial field merges risk semantic mismatches across price/access rules).
  - Visual redesign of landing typography, branding, or course card aesthetics beyond touch-target ergonomics.

### Deferred / Open Questions

#### From 2026-12-04 Review

- **Legacy Supabase E2E Scripts in Verification Contract:** `npm run test:admin` (`backend/scripts/verify-admin.mjs`) and `npm run test:auth` (`backend/scripts/verify-auth.mjs`) depend on legacy Supabase staging configuration and sign staff into `/login` without `admin: true` or `secretKey`, making them unrunnable against the standalone VPS PostgreSQL stack and `U1`. Decide whether to migrate those scripts to standalone PostgreSQL + `/admin/login` or exclude them from this plan's Verification Contract in favor of standalone Playwright and `npm test` checks.

### Deferred to Follow-Up Work

- Phase 3 payment-provider auto-reconciliation, automated invoice resend, and gateway refund execution endpoints (`/api/admin/reconcile`, `/api/admin/invoice-resend`, `/api/admin/refund-process`).
- External shared cache handler (`cacheHandler` + Redis) if post-remediation traffic surpasses single-instance Next.js SSR capacity even with Nginx caching and offloaded bcrypt.

### Sources

- Primary Audit Evidence: `docs/BRUTAL-QA-AUDIT-2026-12-04.md`
- Codebase Architecture & Constraints: `AGENTS.md`, `package.json`, `next.config.ts`, `deploy/nginx.conf`, `deploy/ecosystem.config.cjs`, `docs/VPS-DEPLOYMENT-GUIDE.md`, `backend/scripts/verify-admin.mjs`, `backend/scripts/verify-auth-ui.mjs`, `tests/`

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Restore `/admin/login` Staff Authentication & Gate `admin-direct-login`:** Replace raw `<AdminDirectTerminal />` as the default `/admin/login` experience with `AuthForm` in `admin` mode (Email + Password + Admin Secret Key posting to `POST /api/auth/login` with `admin: true`), keeping `AdminDirectTerminal` strictly conditional on non-production `NODE_ENV !== "production"` with explicit `ENABLE_AGENT_DIRECT_LOGIN === "true"`. Disable `admin-direct-login` in production (`403`), strip `PROVIDER_TEST_EMAIL` / personal email fallback and automatic `role: "admin"` promotion, and rate-limit + constant-time-check `ADMIN_SECRET_KEY` before querying users or passwords.
  - **Rationale:** `/login` explicitly rejects staff with `403 ADMIN_LOGIN_REQUIRED` (`backend/handlers/auth.ts:486-492`), so removing `admin-direct-login` without rendering `AuthForm admin` on `/admin/login` would lock out all admins and support staff.

- KTD2. **Fixed-Digest Key Comparison, HMAC Step-Up Cookies & Dual Rate-Limit Keys:** Hash both expected and provided `ADMIN_SECRET_KEY` values via SHA-256 before `timingSafeEqual` (preventing length-leak `RangeError`), replace `"1"` in `mm_admin_key_verified` with a signed HMAC-SHA256 payload bound to `{ uid, sid, purpose: "admin-key", exp }` matched to the session refresh TTL (verified in both `privileged()` and `/api/auth/me` and cleared on non-admin login), and update `limit()` in `backend/auth/http.ts` to always enforce a trusted-proxy IPv4/IPv6-`/64` bucket alongside any `subject` account bucket while stripping `::ffff:` prefixes.
  - **Rationale:** Covers both brute-force throttling and stolen/spoofed step-up cookies while keeping NAT campuses safe (`login-ip` limit `60` vs `login-account` limit `10`) and rejecting client-forged `x-real-ip` when `TRUSTED_PROXY !== "true"`.

- KTD3. **Runtime Server Origin Resolution Across Auth, Cookies, Payments & Metadata:** Introduce a shared server helper reading `process.env.APP_URL?.trim() || process.env["NEXT_PUBLIC_APP_URL"]?.trim()` (dynamic bracket lookup avoids Webpack/Turbopack compile-time string replacement) across `backend/auth/http.ts`, `backend/auth/cookies.ts`, `backend/handlers/purchase.ts`, `backend/local/http.ts`, `frontend/lib/metadata.ts`, and dynamic `generateMetadata()` in `app/layout.tsx`, emit HSTS in `deploy/nginx.conf`, and derive client OAuth `127.0.0.1` -> `localhost` canonical origin from runtime browser host or `/api/auth/options` instead of build-baked client `NEXT_PUBLIC_APP_URL`.
  - **Rationale:** Next.js `16.4.3` permanently inlines static `process.env.NEXT_PUBLIC_*` reads and static `metadata` exports during `next build`; runtime resolution keeps `.next` builds portable between staging/localhost and HTTPS VPS without `sameOrigin` `403` failures or non-`Secure` cookies. Also preserves `tests/vps-origin.test.tsx` via bracket env lookup.

- KTD4. **Bounded `worker_threads` Bcrypt Pool Instead of Native Addons or Bare `scrypt`:** Offload `bcryptjs` hash and compare operations into a bounded Node `worker_threads` plain-JavaScript/CommonJS `.cjs` worker pool (`BCRYPT_WORKERS` bounded by `<= 4` workers and `MAX_BCRYPT_QUEUE` backpressure returning `503 Retry-After`) wired via `backend/auth/password.ts` across `backend/handlers/auth.ts`, `backend/local/auth.ts`, and `backend/local/seed.ts`, marking external bundling explicitly in `next.config.ts` (`serverExternalPackages` / tracing).
  - **Rationale:** Preserves 100% compatibility with existing `$2b$` password hashes in both production Postgres and PGlite (`LOCAL_DEMO=true`), eliminates main-thread JS event-loop freezes, needs zero native C++ compilation across Windows dev and Ubuntu VPS, and keeps cost mismatches bounded (`DUMMY_BCRYPT_HASH` aligned to cost `12`). Formal bake-off against `argon2` / `node:crypto.scrypt` was close but omitted because both still require `$2b$` legacy verification/migration and introduce either native `.node` prebuild dependencies (`argon2`) or 128 MiB/op `maxmem` OOM hazards (`scrypt` without strict memory caps), whereas worker-pooled bcrypt solves the single-thread stall cleanly with zero data migration risk.

- KTD5. **Single-Instance PM2 + Nginx Header Fix, Keepalive & Thumbnail Cache:** Keep `deploy/ecosystem.config.cjs` single-instance (`instances: 1`, `exec_mode: "fork"`) with `next start --keepAliveTimeout 65000` (greater than Nginx's 60s upstream timeout) and `UV_THREADPOOL_SIZE=8`; in `deploy/nginx.conf`, move shared `proxy_set_header` directives into each `location` block (fixing Nginx's silent `server`-level override bug caused by `Upgrade`/`Connection`), configure `upstream` `keepalive 64`, `worker_connections 2048`, `backlog=1024`, `limit_req_status 429` with high auth NAT burst allowances (`rate=30r/s burst=60` on `/api/auth/`, `rate=5r/m burst=5` on admin-key endpoints), `$scheme`-mapped `Strict-Transport-Security` header compatible with pre-Certbot HTTP `nginx -t` (plus `--hsts` on `certbot --nginx`), and a disk `proxy_cache` zone for immutable `/api/course-thumbnails/` GET responses; document OS `net.core.somaxconn=2048` and `LimitNOFILE=65535` in VPS setup.
  - **Rationale:** Repairs header loss (`X-Real-IP` stripping), stops Nginx `502` premature keepalive drops and 500-burst `ECONNREFUSED`, and removes thumbnail reads from Node/PG pool pressure without invalidating `unstable_cache`.

- KTD6. **Checkout Claim Recovery, Concurrent Polling & New Timestamped SQL Migration:** Add a new migration `backend/database/migrations/202612040037_settlement_and_coupon_hardening.sql` (never editing existing checksummed migrations) that: (a) wraps `course_snapshot->>'title'` and `'slug'` with `COALESCE` in `purchase_settle` (`notification_outbox.body`) and `note` in `refund_decide`, (b) splits `22023` errors across `coupon_discount()` and `purchase_create_order()` into distinct reason phrases/tags (`COUPON_INVALID`, `COUPON_EXPIRED`, `COUPON_COURSE_MISMATCH`, `COUPON_LIMIT_REACHED`, `COUPON_MISMATCH`, `COUPON_MIN_SUBTOTAL`), (c) acquires `pg_advisory_xact_lock` on `(p_user, course.id)` inside `purchase_create_order`, and (d) adds `purchase_release_claim(p_user, p_order, p_claim)` for Razorpay matching UPI release. In TypeScript (`backend/purchase/service.ts`, `backend/purchase/upi-gateway.ts`, `backend/purchase/repository.ts`, `backend/handlers/purchase.ts`), preserve domain `22023` messages on both Postgres and PGlite, serialize `createPurchase` with a per-`userId` async mutex (preventing coupon cross-contamination across concurrent submits), release Razorpay `creation_claim` on `createOrder` error, briefly poll `purchaseOrder` when a concurrent claim or UPI gateway setup is busy before raising `409 SETUP_PENDING`, and wrap the `< INR 510` Shared UPI guard in `GatewayError` (`400 TOTAL_UNSUPPORTED`) instead of unhandled `503`.

- KTD7. **`CourseEditor` Form Reset on `409`, True Dirty State & `admin-api` Cache Tuning:** On `409 STALE_RECORD` in `CourseEditor`, show a clear conflict banner with a **"Reload latest version"** action (guarded by `window.confirm` when `isDirty` is true) that clears `staleConflict` and `error` once `onSaved(course.id)` fetches fresh uncached data (`{ fresh: true }`), and re-initializes the editor cleanly via `key={`${course?.id ?? "new"}-${course?.version ?? 0}`}` on `<CourseEditor>` (resetting both controlled React state and uncontrolled `defaultValue` inputs without stale closure state). Keep `#course-details-form` mounted with `hidden={tab !== "details"}` across tab switches so uncontrolled edits are preserved, hide the Details Save footer on Curriculum, set a dedicated `photoPendingSave` boolean inside `uploadThumbnail()`, add `openingId` spinner feedback in `CourseManager.open(id)`, and shorten `ADMIN_CACHE_TTL_MS` in `frontend/lib/admin-api.ts` from `60_000` to `15_000` (bypassing `adminInFlight` on `fresh: true`).

- KTD8. **Accessible Closed Mobile Drawer, Guest Auth Check Optimization & Touch Targets:** Add `aria-hidden={!drawerOpen}` and React 19 native boolean `inert={!drawerOpen}` onto `<aside id="admin-drawer">` in `frontend/components/admin/admin-workspace.tsx`, add delayed CSS `visibility: hidden` (when not `.is-open`) in `frontend/styles/admin.css`, apply `inert={drawerOpen}` on background admin main/top wrappers while open, and manage focus restoration cleanly across `Escape`, close button, and backdrop overlay via a `wasOpenRef` transition guard. In `app/layout.tsx` and `frontend/components/auth-provider.tsx`, pass cookie existence (`hasSessionCookie`) from SSR cookies so guests skip the redundant mount-time `/api/auth/me` `401` request while keeping `BroadcastChannel` / focus sync when another tab logs in. Enlarge `< 36px` mobile links/buttons in `frontend/styles/globals.css` and `frontend/styles/admin-shared.css` to `>= 40px–44px` hit areas.

- KTD9. **Explicit Patch Pin for Next.js Security Upgrade (`16.4.3` -> `16.4.6`):** Pin `next@16.4.6` and `eslint-config-next@16.4.6` in the final unit rather than letting `next upgrade --agent=security` silently bump minor to `16.5.0`, resolving all 7 moderate `<= 16.4.4` advisories with minimal regression surface.

### High-Level Technical Design

```mermaid
flowchart TB
  C[Client Browser / 500-User Burst] --> N[Nginx Edge: keepalive, backlog=1024, limit_req_status 429]
  N -->|/api/course-thumbnails/*| NC[Nginx Proxy Cache: 30d immutable]
  N -->|location headers Host/X-Real-IP/Proto| NX[Next.js 16.4.6 Server :3000 keepAliveTimeout=65000]
  NX --> RL[limit Helper: IPv4/32 or IPv6/64 + Account Bucket]
  RL -->|/admin/login POST admin:true| AK[SHA-256 timingSafeEqual ADMIN_SECRET_KEY]
  AK --> WP[Bounded bcryptjs worker_threads Pool + Queue Cap]
  WP -->|Valid Staff| CK[HMAC mm_admin_key_verified + Session Cookies secure: runtime APP_URL]
  NX -->|SQL & RPC| PG[PostgreSQL pg.Pool max=25 / PGlite Demo]
```

```mermaid
flowchart TB
  B1[Buyer Tab A: POST /api/purchase/create] --> TX[purchase_create_order FOR UPDATE]
  B2[Buyer Tab B: Concurrent Click] --> TX
  TX -->|Same pending orderId| CL{Claim Gateway Setup}
  CL -->|Claimed = true| GW[Call Razorpay / Shared UPI Gateway]
  GW -->|Success| BD[Bind providerOrderId / UPI ref & clear claim]
  GW -->|Gateway Error| REL[purchase_release_claim / release UPI lock -> Retryable Error]
  CL -->|Claimed = false / Busy| POLL[Short Poll purchaseOrder up to ~2s]
  POLL -->|Ready| OK[Return 200 Complete Order]
  POLL -->|Still Busy| P409[Return 409 SETUP_PENDING]
  BD --> SET[purchase_settle / admin_upi_manual_approve]
  SET --> OUT[COALESCE snapshot/note -> notification_outbox NOT NULL safe]
```

### System-Wide Impact

- **Authentication & Staff Access Lifecycle:** Changing `/admin/login` affects every admin login script and newly invited staff onboarding (`/reset-password?mode=invite` -> staff portal login link). Both `backend/scripts/verify-auth-ui.mjs` and staff invite copy must stay aligned with Email + Password + Admin Key on `/admin/login`.
- **Dual-Database Parity (`pg` + PGlite):** Every SQL migration rule (`coupon_discount`, `purchase_settle`, `purchase_release_claim`, `refund_decide`) and password hashing helper executes in both production PostgreSQL (`DB_MODE=postgres`) and local demo (`LOCAL_DEMO=true`). Existing `0001`–`0036` migration files remain untouched because `backend/local/database.ts` verifies checksums.
- **Test Harness Contracts:** `tests/vps-origin.test.tsx`, `tests/admin-api-cache.test.tsx`, `tests/admin-mobile-drawer.test.tsx`, `tests/course-thumbnails.test.tsx`, and `backend/scripts/verify-admin.mjs` already lock key behavioral contracts and must stay green alongside newly added tests.

### Risks & Dependencies

- **Risk — Webpack/Turbopack Worker Resolution:** `worker_threads` importing `bcryptjs` relative to TypeScript files can break inside compiled `.next/server/chunks/` unless the worker file is shipped as a standalone `.cjs` (or traced explicitly via `outputFileTracingIncludes` / `serverExternalPackages`) and verified with `npm run build` + `next start`.
- **Risk — Unconfigured `TRUSTED_PROXY` vs Direct Port Access:** Enabling `TRUSTED_PROXY=true` if port `3000` is externally exposed on `0.0.0.0` would restore header spoofing; binding `next start --hostname 127.0.0.1` plus firewall/Nginx setup documentation mitigates this completely.
- **Risk — Incomplete Reset on `CourseEditor` Reload:** Because `CourseEditor` mixes controlled `useState` and uncontrolled `defaultValue` inputs, resetting only `useState` without bumping the form `key` leaves DOM values stale on reload; resetting both cleanly prevents silent overwrites.

### Operational / Rollout Notes

- Apply `backend/database/migrations/202612040037_settlement_and_coupon_hardening.sql` on VPS PostgreSQL (`npm run db:migrate -- --apply`) before or alongside deploying the updated Node bundle; all changes are additive/backward-compatible (`CREATE OR REPLACE FUNCTION` + new release helper).
- Ensure `.env` on VPS defines canonical `APP_URL=https://...` (or keeps `NEXT_PUBLIC_APP_URL` synced) and `TRUSTED_PROXY=true`, and update `/etc/nginx` with the repaired `location` headers, `upstream keepalive`, `proxy_cache_path`, and `net.core.somaxconn=2048`.

---

## Implementation Units

| U-ID | Title                                                                 | Primary Files Touched                                                                                                                                                                                                                                          | Depends On |
| :--- | :-------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| U1   | Admin Portal Login, Key Hardening & HMAC Cookie                       | `backend/handlers/auth.ts`, `backend/local/http.ts`, `backend/auth/session.ts`, `backend/auth/standalone.ts`, `app/admin/login/page.tsx`, `frontend/components/auth-form.tsx`, `frontend/components/admin/admin-direct-terminal.tsx`                           | —          |
| U2   | Dual IPv4/IPv6 Rate Limiting & Trusted Proxy Guard                    | `backend/auth/http.ts`, `backend/handlers/auth.ts`, `tests/rate-limit-proxy.test.ts`                                                                                                                                                                           | U1         |
| U3   | Runtime App Origin & Secure Cookie Portability                        | `backend/auth/http.ts`, `backend/auth/cookies.ts`, `backend/handlers/auth.ts`, `backend/handlers/purchase.ts`, `backend/local/http.ts`, `backend/notifications/delivery.ts`, `frontend/lib/metadata.ts`, `app/layout.tsx`, `frontend/components/auth-form.tsx` | —          |
| U4   | Bounded `worker_threads` Bcrypt Offloading                            | `backend/auth/password.ts`, `backend/auth/password-worker.cjs`, `backend/auth/http.ts`, `backend/local/http.ts`, `backend/handlers/auth.ts`, `backend/local/auth.ts`, `backend/local/seed.ts`, `next.config.ts`                                                | U1         |
| U5   | Nginx Proxy Headers, Keepalive, Thumbnail Cache & PM2 Tuning          | `deploy/nginx.conf`, `deploy/ecosystem.config.cjs`, `deploy/setup-vps.sh`, `docs/VPS-DEPLOYMENT-GUIDE.md`                                                                                                                                                      | U3         |
| U6   | SQL Settlement Null Guard, Claim Release & Coupon Errors              | `backend/database/migrations/202612040037_settlement_and_coupon_hardening.sql`, `backend/purchase/repository.ts`, `backend/purchase/service.ts`, `backend/purchase/upi-gateway.ts`, `backend/handlers/purchase.ts`                                             | —          |
| U7   | Checkout Error Clarity & Admin Settings/Coupons UI                    | `frontend/components/purchase-checkout.tsx`, `frontend/components/admin/coupons-panel.tsx`, `frontend/components/admin/settings-panel.tsx`, `frontend/components/admin/team-panel.tsx`                                                                         | U6         |
| U8   | Dual-Admin `409` Reload Recovery, Dirty Tracking & Cache TTL          | `frontend/components/admin/course-editor.tsx`, `frontend/components/admin/course-manager.tsx`, `frontend/lib/admin-api.ts`                                                                                                                                     | —          |
| U9   | Mobile Drawer A11y (`inert`), Guest `/api/auth/me` Skip & Tap Targets | `frontend/components/admin/admin-workspace.tsx`, `frontend/styles/admin.css`, `frontend/components/auth-provider.tsx`, `frontend/layouts/root-layout.tsx`, `app/layout.tsx`, `frontend/styles/globals.css`, `frontend/styles/admin-shared.css`                 | —          |
| U10  | Next.js `16.4.6` Security Patch & Full Regression Verification        | `package.json`, `package-lock.json`, `next.config.ts`                                                                                                                                                                                                          | U1–U9      |

### U1. Admin Portal Login, Key Hardening & HMAC Cookie

- **Goal:** Eliminate unthrottled admin-key brute force, timing side channels, passwordless production auto-login/promotion, and unsigned step-up cookies while keeping `/admin/login` working for all `admin` and `support` staff.
- **Requirements:** R1, R2, R3
- **Dependencies:** None
- **Files:**
  - `backend/handlers/auth.ts`
  - `backend/local/http.ts`
  - `backend/auth/session.ts`
  - `backend/auth/standalone.ts`
  - `app/admin/login/page.tsx`
  - `frontend/components/admin/admin-direct-terminal.tsx`
  - `frontend/components/auth-form.tsx`
  - `backend/scripts/verify-auth-ui.mjs`
  - `tests/admin-auth-hardening.test.ts` (create)
- **Approach:**
  1. Refactor `isValidAdminSecretKey` in `backend/handlers/auth.ts` per `KTD2` so both candidate and configured secrets are SHA-256 digested before `timingSafeEqual`, returning `false` cleanly if missing.
  2. Call `await limit(...)` before validating keys or passwords on `verify-admin-key` (5 attempts / 15m), `admin-direct-login` (5 attempts / 15m), and `login` when `input.admin === true` (calling `limit(request, "admin-key", "", 5, 900)` in addition to `login-ip` and `login-account`).
  3. Per `KTD1`, reject `admin-direct-login` with `403 FEATURE_DISABLED` unless `process.env.NODE_ENV !== "production"` and `process.env.ENABLE_AGENT_DIRECT_LOGIN === "true"`; strip fallback personal emails (`devhsolanki2006@gmail.com`) and automatic `profiles.role = "admin"` upserts so dev direct-login requires an explicit or pre-existing admin account.
  4. Replace static `"1"` in `mm_admin_key_verified` with a helper signing and verifying `{ uid, sid, purpose: "admin-key", exp }` via `authTokenSecret()` with session lifetime expiration; enforce that helper inside `privileged()` (`backend/auth/session.ts`) and `/api/auth/me` (`backend/handlers/auth.ts`), and clear `mm_admin_key_verified` whenever non-admin login runs.
  5. Update `frontend/components/auth-form.tsx` to render a labeled, masked Admin Secret Key input (`name="secretKey"`) with show/hide toggle and required validation when `admin && mode === "login"` (read from `FormData` inside `submit()`), hide Google OAuth and `/signup` links in admin mode, permit optional `secretKey` inside the `.strict()` login schema in `backend/local/http.ts` (`localAuthRequest`) so `LOCAL_DEMO=true` matches cleanly, and update `app/admin/login/page.tsx` so `AuthForm` (`admin={true}`) renders by default while `AdminDirectTerminal` is reachable only via explicit `/admin/login?direct=1` when `NODE_ENV !== "production"` and `ENABLE_AGENT_DIRECT_LOGIN === "true"` (ensuring `AuthPage` and `AdminDirectTerminal` never emit two `<main>` landmarks together). Also align invited-staff links where `/login` redirects privileged users to `/admin/login`.
- **Patterns to follow:** `sealToken` / `openToken` / `authTokenSecret()` in `backend/auth/standalone.ts`; existing `AuthForm` `admin` prop in `frontend/components/auth-form.tsx`.
- **Test scenarios:**
  - _Happy path:_ Admin signing in via `POST /api/auth/login` with valid `email`, `password`, `secretKey`, and `admin: true` receives signed HMAC `mm_admin_key_verified`, passes `privileged()`, and renders `/admin`.
  - _Happy path:_ Support staff logging in on `/admin/login` with valid credentials + secret key reaches MFA/workspace without `403` lockout; non-admin login deletes any stale `mm_admin_key_verified` cookie.
  - _Edge case:_ Submitting empty, 1-char, or 500-char `secretKey` fails in constant time (`401`) without `RangeError` `500`.
  - _Error path:_ 6th wrong guess to `/api/auth/verify-admin-key` returns `429 RATE_LIMITED`; forged or mismatched-session `mm_admin_key_verified=1` cookie is rejected by `/api/admin/courses` with `403 MFA_REQUIRED`.
  - _Error path:_ Calling `POST /api/auth/admin-direct-login` when `NODE_ENV=production` returns `403` even with the real `ADMIN_SECRET_KEY`.
  - _Integration scenario:_ Invited staff member setting password via `/reset-password?mode=invite` can complete sign-in cleanly via `/admin/login`.
- **Verification:** `tests/admin-auth-hardening.test.ts` passes all assertions; `backend/scripts/verify-auth-ui.mjs` loads `/admin/login` cleanly without broken form elements or layout errors.

### U2. Dual IPv4/IPv6 Rate Limiting & Trusted Proxy Guard

- **Goal:** Prevent header-spoofing evasion of auth rate limits while ensuring legitimate multi-user traffic behind Nginx or IPv6 SLAAC allocations is bucketed accurately.
- **Requirements:** R1, R4
- **Dependencies:** U1
- **Files:**
  - `backend/auth/http.ts`
  - `backend/handlers/auth.ts`
  - `tests/rate-limit-proxy.test.ts` (create)
  - `tests/vps-hardening.test.ts`
- **Approach:**
  1. Add a client IP normalization helper in `backend/auth/http.ts` per `KTD2`: unwrap `::ffff:` IPv4-mapped addresses back to IPv4, keep IPv4 `/32`, and zero the lower 64 bits of IPv6 addresses to `/64` prefix strings.
  2. Restrict trusting `x-real-ip` / `x-forwarded-for` outside Vercel strictly to `process.env.TRUSTED_PROXY === "true"` (preferring Nginx-overwritten `x-real-ip` over multi-hop `x-forwarded-for` so client spoofing behind Nginx cannot inject fake prefixes); default to `"local"` when untrusted.
  3. Scope dual bucketing inside `limit()` strictly to callers where `subject` is empty or an explicit `ipMax` threshold option is provided (enforcing `${action}:ip:${ipBucket}` alongside `${action}:account:${subject}` without capping unrelated authenticated non-auth NAT routes such as `purchase:*`, `billing-history`, `learning-*`, `refund-request`, or `upi-relay`).
  4. Update all auth call sites (`login`, `signup`, `forgot-password`, `verify-admin-key`, `admin-direct-login`, `mfa`) to supply intentional `ipMax` vs account limits so corporate/campus NAT users aren't falsely locked at `10` attempts across distinct accounts.
- **Execution note:** Keep `tests/rate-limit-proxy.test.ts` isolated using `Request` objects directly so local dev without Nginx works cleanly.
- **Patterns to follow:** Existing `limit()` + `auth_consume_limit` RPC contract in `backend/auth/http.ts`.
- **Test scenarios:**
  - _Happy path:_ Two different IPv6 `/64` SLAAC addresses (`2001:db8:1:2::1` and `2001:db8:1:2::9999`) share the same normalized `/64` IP bucket when `TRUSTED_PROXY=true`.
  - _Edge case:_ IPv4-mapped IPv6 (`::ffff:203.0.113.5`) normalizes to `203.0.113.5` instead of collapsing disparate `/16` IPv4 networks into `::ffff:203.0/64`.
  - _Error path:_ Rotating `x-real-ip` and `x-forwarded-for` headers with `TRUSTED_PROXY` unset ignores forged headers, hits the shared `"local"` threshold, and returns `429 RATE_LIMITED`.
  - _Integration scenario:_ 12 distinct users behind one NAT IP (`TRUSTED_PROXY=true`) with valid credentials or <60 failures succeed, while a single attacker exceeding the IP burst fails with `429`.
- **Verification:** `tests/rate-limit-proxy.test.ts` and `tests/vps-hardening.test.ts` pass cleanly.

### U3. Runtime App Origin & Secure Cookie Portability

- **Goal:** Eliminate compile-time `NEXT_PUBLIC_APP_URL` inlining across all server bundles and cookie flags so one built `.next` artifact works securely on any configured domain, port, or HTTPS/HTTP stage.
- **Requirements:** R5
- **Dependencies:** None
- **Files:**
  - `backend/auth/http.ts`
  - `backend/auth/cookies.ts`
  - `backend/handlers/purchase.ts`
  - `backend/local/http.ts`
  - `backend/notifications/delivery.ts`
  - `frontend/lib/metadata.ts`
  - `app/layout.tsx`
  - `frontend/components/auth-form.tsx`
  - `backend/handlers/auth.ts`
  - `next.config.ts`
  - `tests/vps-origin.test.tsx`
- **Approach:**
  1. Per `KTD3`, extract a single server runtime helper `runtimeAppUrl()` reading `process.env.APP_URL?.trim() || process.env["NEXT_PUBLIC_APP_URL"]?.trim()` via dynamic lookup (`process.env["..."]` prevents bundler replacement) and reuse it in `appOrigin()` (`backend/auth/http.ts`), `secureCookies()` (`backend/auth/cookies.ts`), `create` origin resolution (`backend/handlers/purchase.ts`), `purchaseOrigin()` and `LOCAL_SESSION_COOKIE` policy (`backend/local/http.ts`), `backend/notifications/delivery.ts`, and `siteOrigin()` (`frontend/lib/metadata.ts`).
  2. In both `appOrigin()` (`backend/auth/http.ts`) and `purchaseOrigin()` (`backend/local/http.ts`), when `NODE_ENV === "production"` and no runtime URL is configured (or non-HTTPS on a non-local host), throw `503` unconditionally instead of falling back to `x-forwarded-host`, `host`, or `request.url`.
  3. Convert static `export const metadata` in `app/layout.tsx` to `export async function generateMetadata()` calling `await connection()` (per `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/connection.md`) before `siteOrigin()` so canonical metadata isn't frozen to build-time `localhost:3000`.
  4. Update `options()` in `backend/handlers/auth.ts` to expose runtime canonical origin on `/api/auth/options`, and update `frontend/components/auth-form.tsx` so local-host convenience redirect inspects runtime `/api/auth/options` or `window.location` rather than compile-time `process.env.NEXT_PUBLIC_APP_URL`.
  5. Keep `next.config.ts` headers non-breaking for local HTTP testing and let Nginx emit `Strict-Transport-Security` cleanly on HTTPS VPS (`U5`).
- **Patterns to follow:** Dynamic env test stubbing in `tests/vps-origin.test.tsx`; `await connection()` usage per local Next.js docs.
- **Test scenarios:**
  - _Happy path:_ Starting an existing production build with `APP_URL=https://academy.indianxtrade.com` passes `sameOrigin()` for `Origin: https://academy.indianxtrade.com`, emits `Secure` cookies, and generates `https://academy.indianxtrade.com` `metadataBase`.
  - _Edge case:_ Running the same build on `http://127.0.0.1:3022` with `APP_URL=http://127.0.0.1:3022` accepts `POST` requests from `127.0.0.1:3022` without `403 ORIGIN_REQUIRED`.
  - _Error path:_ When `NODE_ENV=production` and both `APP_URL` and `NEXT_PUBLIC_APP_URL` are unset, `appOrigin()` fails closed (`503`) even when `X-Forwarded-Host: evil.com` is sent.
  - _Integration scenario:_ Inspect built `.next/server/chunks/` via automated build verification test asserting zero hardcoded `"http://localhost:3000"` origin comparisons remain in server route handlers.
- **Verification:** `tests/vps-origin.test.tsx` passes; rebuilt server chunks resolve runtime `APP_URL` cleanly across arbitrary ports/hosts.

### U4. Bounded `worker_threads` Bcrypt Offloading

- **Goal:** Prevent CPU-bound password hashing and verification from blocking the Node.js event loop under 50+ concurrent logins/signups while staying 100% compatible with existing `$2b$` hashes and `LOCAL_DEMO`.
- **Requirements:** R6
- **Dependencies:** U1
- **Files:**
  - `backend/auth/password.ts` (create)
  - `backend/auth/password-worker.cjs` (create)
  - `backend/auth/http.ts`
  - `backend/local/http.ts`
  - `backend/handlers/auth.ts`
  - `backend/local/auth.ts`
  - `backend/local/seed.ts`
  - `next.config.ts`
  - `tests/password-worker.test.ts` (create)
- **Approach:**
  1. Per `KTD4`, create `backend/auth/password-worker.cjs` (plain CommonJS script executing `bcryptjs.hash` / `bcryptjs.compare` via `parentPort` message passing) and `backend/auth/password.ts` exposing async `hashPassword(plain)` and `verifyPassword(plain, hash)`.
  2. Inside `backend/auth/password.ts`, maintain a fixed-size singleton worker pool on `globalThis` (bounded by `BCRYPT_WORKERS` defaulting to `Math.min(4, Math.max(2, cpus - 1))`) with FIFO queue capping (`MAX_BCRYPT_QUEUE`, defaulting to `>= 64` so 50-login stress bursts never false-trip while excess saturation rejects with typed `503` + `retryAfter`) and clean worker respawn on unexpected exit. Extend `AuthError` and `failure()` in `backend/auth/http.ts` (and `localAuthRequest()` in `backend/local/http.ts`) to emit the HTTP `Retry-After` header whenever `retryAfter` is present.
  3. Replace direct `bcrypt.hash` / `bcrypt.compare` imports in `backend/handlers/auth.ts`, `backend/local/auth.ts`, and `backend/local/seed.ts` with `backend/auth/password.ts`; align `DUMMY_BCRYPT_HASH` cost in `backend/handlers/auth.ts` to cost `12` matching `hashPassword` so nonexistent-email vs valid-email login timings match.
  4. Configure `next.config.ts` (`serverExternalPackages` / `outputFileTracingIncludes`) so `password-worker.cjs` and `bcryptjs` are reliably resolved in production builds (`next build --webpack` and Turbopack) without broken chunk-relative URLs.
- **Execution note:** Avoid spawning one worker per request or importing TypeScript files inside `new Worker(...)`; test directly against compiled `.next` output as well as `node --test`.
- **Patterns to follow:** `globalThis[Symbol.for(...)]` singleton pattern in `backend/database/postgres.ts`.
- **Test scenarios:**
  - _Happy path:_ `hashPassword` produces standard `$2b$12$` hash and `verifyPassword` verifies both new hashes and legacy seeded `$2b$10$` / `$2b$12$` hashes accurately.
  - _Edge case:_ Worker crash triggers automatic pool replacement without wedging queued callers.
  - _Error path:_ Queueing beyond `MAX_BCRYPT_QUEUE` rejects immediately with backpressure `503` instead of unbounded memory growth.
  - _Integration scenario:_ Firing 50 concurrent `verifyPassword` calls leaves main-thread timer jitter / `/api/health` loop responsiveness well under 50ms.
- **Verification:** `tests/password-worker.test.ts` passes; `next build` bundles cleanly with `password-worker.cjs` executing under `next start`.

### U5. Nginx Proxy Headers, Keepalive, Thumbnail Cache & PM2 Tuning

- **Goal:** Fix Nginx's `location`-level header wipeout, eliminate `ECONNREFUSED` socket drops under 500-user bursts, align keepalive timeouts to eliminate `502` races, and offload immutable thumbnail reads from Node/Postgres.
- **Requirements:** R7
- **Dependencies:** U3
- **Files:**
  - `deploy/nginx.conf`
  - `deploy/ecosystem.config.cjs`
  - `deploy/setup-vps.sh`
  - `docs/VPS-DEPLOYMENT-GUIDE.md`
  - `app/api/course-thumbnails/[id]/route.ts` (verify headers cleanly)
- **Approach:**
  1. Per `KTD5`, fix `deploy/nginx.conf`: declare `upstream nextjs_upstream` (`server 127.0.0.1:3000; keepalive 64;`), configure HTTP auth `limit_req_zone` with `limit_req_status 429;` and sized bursts (`rate=30r/s burst=60 nodelay` on `/api/auth/` so 50-login NAT bursts pass to Node's IP bucket cleanly, plus stricter `rate=5r/m burst=5` on `/api/auth/verify-admin-key` and `/api/auth/admin-direct-login`), add a disk `proxy_cache_path` zone for `GET /api/course-thumbnails/`, and repeat all required `proxy_set_header` directives (`Host`, `X-Real-IP $remote_addr`, `X-Forwarded-For $proxy_add_x_forwarded_for`, `X-Forwarded-Proto $scheme`, `Connection ""`, `proxy_http_version 1.1`) inside **every** `location` block so Nginx never silently cancels `server`-level headers.
  2. Keep pre-Certbot port-80 `deploy/nginx.conf` compatible with `nginx -t` (avoiding unissued `listen 443 ssl` failures), emit HSTS safely via `$scheme`-mapped header variable repeated in every header-overriding `location` block (empty over HTTP, active over HTTPS), add `listen ... backlog=1024`, and pass `--hsts` to `certbot --nginx` in `deploy/setup-vps.sh` and `docs/VPS-DEPLOYMENT-GUIDE.md`.
  3. Update `deploy/ecosystem.config.cjs` keeping `instances: 1` (single-instance consistency for `unstable_cache`), passing `--keepAliveTimeout 65000` to `next start`, and setting `UV_THREADPOOL_SIZE: "8"` and `TRUSTED_PROXY: "true"` in `env` before Node starts.
  4. Update `deploy/setup-vps.sh` and `docs/VPS-DEPLOYMENT-GUIDE.md` with `/etc/sysctl.d/99-academy-tuning.conf` (`net.core.somaxconn=2048`, `net.ipv4.tcp_max_syn_backlog=2048`), `worker_connections 2048` / `LimitNOFILE=65535`, and strict UFW block on port `3000` externally (`127.0.0.1` loopback only).
- **Test scenarios:**
  - `Test expectation: none -- infrastructure/proxy config unit validated via nginx -t config validation and post-build 500-user HTTP burst smoke benchmark in Verification Contract.`
- **Verification:** `nginx -t` validates cleanly (where installed), `ecosystem.config.cjs` parses cleanly, and 500-burst load probe via Nginx shows `0` `ECONNREFUSED` and preserved `X-Real-IP` at Node.

### U6. SQL Settlement Null Guard, Claim Release & Coupon Errors

- **Goal:** Prevent payment settlement `NULL` crashes in `notification_outbox`, eliminate concurrent `POST /api/purchase/create` `503`/null-order races, and propagate specific coupon error reasons across SQL, repository, and handlers.
- **Requirements:** R8, R9, R10
- **Dependencies:** None
- **Files:**
  - `backend/database/migrations/202612040037_settlement_and_coupon_hardening.sql` (create)
  - `backend/purchase/repository.ts`
  - `backend/purchase/service.ts`
  - `backend/handlers/purchase.ts`
  - `backend/purchase/upi-gateway.ts`
  - `tests/admin-upi-manual-approve.test.ts`
  - `tests/shared-upi-purchase.test.tsx`
  - `tests/purchase-concurrency.test.ts` (create)
- **Approach:**
  1. Create a new forward-only migration `backend/database/migrations/202612040037_settlement_and_coupon_hardening.sql` per `KTD6`:
     - Update `purchase_settle` to wrap `(o.course_snapshot->>'title')` with `COALESCE(NULLIF(o.course_snapshot->>'title', ''), 'Course')` and `(o.course_snapshot->>'slug')` with `COALESCE(NULLIF(o.course_snapshot->>'slug', ''), o.course_id::text)` so `notification_outbox.body` is never `NULL`.
     - Update `refund_decide` so rejected review notes use `COALESCE(NULLIF(trim(p_data->>'note'), ''), 'No additional note provided.')`.
     - Update `purchase_create_order` to acquire `pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || c.id::text, 0))` (so concurrent creates never leak `23505 ALREADY_OWNED` from `orders_user_idempotency_idx`) and add `purchase_release_claim(p_user uuid, p_order uuid, p_claim uuid)` to clear expired/failed Razorpay `creation_claim` rows before returning errors.
     - Refine `22023` exception messages/prefixes (`COUPON_INVALID:`, `COUPON_EXPIRED:`, `COUPON_COURSE_MISMATCH:`, `COUPON_LIMIT_REACHED:`, `COUPON_MISMATCH:`, `COUPON_MIN_SUBTOTAL:`) across `coupon_discount()` and `purchase_create_order()` so unknown, expired, course-mismatched, changed-order, and subtotal-rejected coupons are distinguishable.
  2. In `backend/purchase/repository.ts` and `backend/handlers/purchase.ts`, pass through recognized domain `22023` messages (converting all six tag prefixes cleanly to `{ code, error }` JSON responses with HTTP `400`) on both PostgreSQL and PGlite (`LOCAL_DEMO`) without exposing raw PostgreSQL internals.
  3. Serialize `createPurchase` in `backend/purchase/service.ts` per `userId` via an in-process async mutex queue (preventing coupon cross-contamination across concurrent submits rather than sharing coalesced promises), release Razorpay `creation_claim` in a `catch` block if `provider.createOrder` fails, poll `purchaseOrder` briefly (~2s total across short intervals) in `backend/purchase/service.ts` when `claimed === false` and in `backend/purchase/upi-gateway.ts` (`bindGatewayPurchase`) when `setup.state === "busy"` before raising `GatewayError("SETUP_PENDING")` (`409`), and convert Shared UPI `< INR 510` validation to `GatewayError` (`400 TOTAL_UNSUPPORTED`) so handlers never return `503`.
- **Execution note:** Write failing SQL/concurrency tests first in `tests/admin-upi-manual-approve.test.ts` and `tests/purchase-concurrency.test.ts` reproducing the empty-snapshot outbox crash and expired coupon message masking before adding the migration and TS updates.
- **Patterns to follow:** `purchase_upi_gateway_release` signature in `202611080022_upi_payments.sql`; PGlite migration test pattern in `tests/admin-upi-manual-approve.test.ts`.
- **Test scenarios:**
  - _Happy path:_ Settling a pending order with empty `{}` `course_snapshot` via `admin_upi_manual_approve` succeeds (`200`) and inserts non-null `notification_outbox.body`.
  - _Happy path:_ Applying an active, valid coupon updates quote totals accurately; double-clicking Pay concurrently converges cleanly onto one order with populated gateway fields.
  - _Edge case:_ Order below Shared UPI minimum (`< 51000` paise) returns HTTP `400 TOTAL_UNSUPPORTED` rather than `503`; rejected refund without `note` inserts non-null `notification_outbox.body`.
  - _Error path:_ Applying an unknown coupon (`BADCODE`) returns `400 COUPON_INVALID`; expired coupon (`NIKHIL`) returns `400 COUPON_EXPIRED`; course-restricted coupon on another course returns `400 COUPON_COURSE_MISMATCH`.
  - _Error path:_ Failed `provider.createOrder` releases Razorpay `creation_claim` immediately so a retry attempt succeeds without waiting 2 minutes.
- **Verification:** `npm test` (including new PGlite migration and concurrency specs) and `npm run test:unit` pass cleanly.

### U7. Checkout Error Clarity & Admin Settings/Coupons UI

- **Goal:** Surface clear coupon messages on both UPI and Razorpay/mock checkout paths, fix stale Supabase/Vercel copy in admin settings and team panels, and highlight expired coupons in admin listings.
- **Requirements:** R10, R12, R13
- **Dependencies:** U6
- **Files:**
  - `frontend/components/purchase-checkout.tsx`
  - `frontend/components/admin/coupons-panel.tsx`
  - `frontend/components/admin/settings-panel.tsx`
  - `frontend/components/admin/team-panel.tsx`
  - `tests/checkout-coupon-ux.test.tsx` (create)
- **Approach:**
  1. Refactor `frontend/components/purchase-checkout.tsx` to use a dedicated `couponError` state rendered inside an accessible `role="alert"` region linked via `aria-describedby` in **both** the `provider === "upi"` (`#ix-coupon`) and `provider === "razorpay" | "mock"` (`CheckoutLayout`) branches, sharing `applyCoupon()` across both and clearing `couponError` on coupon input change, `"I don't have a coupon"` click, and payment submit.
  2. In `frontend/components/admin/coupons-panel.tsx`, compute `isExpired = Boolean(c.expires_at && Date.parse(c.expires_at) <= Date.now())` and display a clear `"Expired"` badge whenever `isExpired` is true even if `c.active` remains enabled.
  3. Replace stale Supabase SQL Editor migration message in `frontend/components/admin/settings-panel.tsx` with VPS PostgreSQL `npm run db:migrate -- --apply` wording, and update stale Vercel secret instructions in `frontend/components/admin/team-panel.tsx` to reference VPS environment configuration.
- **Patterns to follow:** Existing status badge styles and error alerts in `frontend/components/admin/*.tsx`.
- **Test scenarios:**
  - _Happy path:_ Applying an expired coupon in `PurchaseCheckout` displays `"This coupon has expired."` inside the coupon alert region in both UPI and Razorpay checkout views instead of generic order retry copy.
  - _Edge case:_ `CouponsPanel` renders an `"Expired"` badge for an `active: true` coupon whose `expires_at` is in the past, while keeping `"Enabled"` for unexpired active coupons.
  - _Error path:_ Submitting an invalid coupon clears prior applied discount state cleanly and displays `"Invalid coupon code."`, and editing the coupon input or submitting payment clears `couponError`.
- **Verification:** `tests/checkout-coupon-ux.test.tsx` passes cleanly via Vitest.

### U8. Dual-Admin `409` Reload Recovery, Dirty Tracking & Cache TTL

- **Goal:** Protect collaborating admins from silent overwrites and confusing UI banners with one-click `409` reload recovery, real dirty/photo state tracking, opening spinners, and shorter cache TTLs.
- **Requirements:** R11, R12
- **Dependencies:** None
- **Files:**
  - `frontend/components/admin/course-editor.tsx`
  - `frontend/components/admin/course-manager.tsx`
  - `frontend/lib/admin-api.ts`
  - `tests/admin-api-cache.test.tsx`
  - `tests/course-thumbnails.test.tsx`
  - `tests/course-editor-conflict.test.tsx` (create)
- **Approach:**
  1. Per `KTD7`, update `frontend/lib/admin-api.ts`: lower `ADMIN_CACHE_TTL_MS` from `60_000` to `15_000`, bypass `adminInFlight` coalescing when `options?.fresh === true`, and add explicit refresh affordances where two admins collaborate.
  2. In `frontend/components/admin/course-manager.tsx`, add `openingId` state so clicking Edit, title, or thumbnail shows `"Opening…"` and disables concurrent opens, call `adminApi(\`course?id=${id}\`, undefined, { fresh: true })`inside`open(id)`so admins always load the latest version, and key`<CourseEditor>`on`${course?.id ?? "new"}-${course?.version ?? 0}`so reloaded props cleanly reset both controlled React state and uncontrolled`defaultValue` inputs.
  3. In `frontend/components/admin/course-editor.tsx`:
     - Track `isDirty` (triggered by form `onChange` / `onInput`, outcome list edits, artwork/thumbnail changes, and `Remove thumbnail`, cleared on successful `course_save` or reload) so the footer shows `"Unsaved changes"` only when dirty and `"All changes saved"` cleanly otherwise.
     - Keep `#course-details-form` mounted with `hidden={tab !== "details"}` across tab switches so uncontrolled `defaultValue` edits survive visits to the `Curriculum` tab, while hiding only the Details-only Save footer when `tab === "curriculum"`.
     - Track `photoPendingSave` state (set to `true` only inside `uploadThumbnail()`, reset on save/remove/reload) so `"Device photo uploaded. Save changes to apply it."` disappears after saving and does not appear when opening existing courses with uploaded thumbnails.
     - On `AdminError` with `status === 409` (`STALE_RECORD`) from Details, Curriculum, or course visibility actions, set `staleConflict = true` and render an inline **"Reload latest version"** button; when clicked, confirm via `window.confirm` if `isDirty` is true, clear `staleConflict` and `error`, and await `onSaved(course.id)` so the incremented version key remounts fresh server state.
- **Execution note:** Keep `tests/course-thumbnails.test.tsx` and `tests/admin-api-cache.test.tsx` passing throughout without altering their core assertions.
- **Patterns to follow:** `AdminError` handling and existing `window.confirm` confirmation in `frontend/components/admin/course-editor.tsx`; `admin-api` caching assertions in `tests/admin-api-cache.test.tsx`.
- **Test scenarios:**
  - _Happy path:_ Opening a saved course with an uploaded `/api/course-thumbnails/...` URL shows `"All changes saved"` (never `"Unsaved changes"`) and does not show `"Device photo uploaded. Save changes to apply it."`.
  - _Happy path:_ Uploading a new photo shows `"Device photo uploaded. Save changes to apply it."` and sets `isDirty`; clicking Save changes clears both flags upon success.
  - _Edge case:_ Editing uncontrolled Details fields, switching to the `Curriculum` tab, and switching back preserves edits while keeping the Details Save footer hidden while Curriculum is active.
  - _Error / Recovery scenario:_ Receiving `409 STALE_RECORD` keeps the error alert visible alongside `"Reload latest version"`; clicking Reload asks `window.confirm` when dirty, fetches fresh `course?id=...`, remounts controlled and uncontrolled inputs (`title`, `slug`, `price`) to the server's newer values cleanly, clears `staleConflict`, and subsequent Save uses the new `version` and succeeds (`200`).
  - _Unit cache scenario:_ `adminApi` with `{ fresh: true }` bypasses both cached map and stale in-flight requests, while consecutive non-fresh calls still deduplicate within the `15s` TTL.
- **Verification:** `tests/course-editor-conflict.test.tsx`, `tests/course-thumbnails.test.tsx`, and `tests/admin-api-cache.test.tsx` pass cleanly.

### U9. Mobile Drawer A11y (`inert`), Guest `/api/auth/me` Skip & Tap Targets

- **Goal:** Make the closed mobile admin drawer inaccessible to Tab and screen readers, eliminate wasted guest `/api/auth/me` `401` fetches on initial `/` page visits, and give mobile header/footer links ergonomic tap height (`>= 40px–44px`).
- **Requirements:** R14
- **Dependencies:** None
- **Files:**
  - `frontend/components/admin/admin-workspace.tsx`
  - `frontend/styles/admin.css`
  - `frontend/components/auth-provider.tsx`
  - `frontend/layouts/root-layout.tsx`
  - `app/layout.tsx`
  - `frontend/styles/globals.css`
  - `frontend/styles/admin-shared.css`
  - `tests/admin-mobile-drawer.test.tsx`
  - `tests/guest-auth-skip.test.tsx` (create)
- **Approach:**
  1. Per `KTD8`, add `aria-hidden={!drawerOpen}` and boolean `inert={!drawerOpen}` to `<aside id="admin-drawer">` in `frontend/components/admin/admin-workspace.tsx`; add `inert={drawerOpen}` to the background shell container while open so screen readers remain confined inside the modal dialog without warning.
  2. Update `frontend/styles/admin.css` on `.admin-drawer` so closed state applies `visibility: hidden; transition: transform 0.25s ease, visibility 0s linear 0.25s;` while `.admin-drawer.is-open` switches immediately to `visibility: visible; transition: transform 0.25s ease, visibility 0s linear 0s;` (honoring `prefers-reduced-motion`).
  3. Add a `wasOpenRef` `useEffect` in `AdminWorkspace` so `drawerOpen` transitioning `true -> false` (whether via `Escape`, close button, link click, or overlay backdrop click) cleanly restores focus to `menuButtonRef.current` without stealing focus on initial mount.
  4. In `app/layout.tsx` (which already inspects request context via headers), check `(await cookies())` for presence of `mm_access`, `mm_refresh`, or `mm_local_session` and thread `hasSessionCookie` through `frontend/layouts/root-layout.tsx` into `<AuthProvider hasSessionCookie={...}>`. In `frontend/components/auth-provider.tsx`, skip the initial mount `/api/auth/me` fetch and unauthenticated `onFocus` fetches when `!hasSessionCookie`, marking state `{ user: null, ready: true }` immediately, and publish/subscribe to `BroadcastChannel` / `storage` auth events on resolved sign-in or `clear()` so returning to an open guest tab after logging in on another tab triggers a clean sync.
  5. Adjust mobile `@media (max-width: 600px)` padding / `min-height` in `frontend/styles/globals.css` and `frontend/styles/admin-shared.css` so `.footer-links a`, `.theme-toggle`, `.mobile-menu-button`, and `.button-sm` reach `40px–44px` hit height with `0px` horizontal overflow on `390px`.
- **Patterns to follow:** React 19 native `inert` boolean prop already verified in `frontend/components/student-dashboard.tsx`.
- **Test scenarios:**
  - _Happy path (Drawer A11y):_ While `drawerOpen === false`, `#admin-drawer` has `aria-hidden="true"` and `inert`; opening it removes both, moves focus inside, closing via backdrop or `Escape` restores `drawerOpen === false` and returns focus to menu toggle.
  - _Happy path (Guest Auth):_ Mounting `AuthProvider` with `hasSessionCookie={false}` resolves `ready: true, user: null` with **zero** initial or unauthenticated-focus `fetch("/api/auth/me")` calls; broadcasting a login sync event or mounting with `hasSessionCookie={true}` fetches `/api/auth/me` normally.
  - _Edge case:_ `AdminWorkspace` mounting on desktop does not steal focus to `menuButtonRef` on initial render (`wasOpenRef.current` guard).
  - _Integration scenario:_ Existing `tests/admin-mobile-drawer.test.tsx` passes alongside new closed-drawer `inert` assertions.
- **Verification:** `tests/admin-mobile-drawer.test.tsx` and `tests/guest-auth-skip.test.tsx` pass cleanly; Playwright `390x844` check shows zero tap targets `< 40px` on primary header/course/footer links and zero horizontal overflow.

### U10. Next.js `16.4.6` Security Patch & Full Regression Verification

- **Goal:** Patch the 7 applicable Next.js `<= 16.4.4` moderate advisories (`GHSA-7qx7-33qx-rqx2`, `GHSA-pc58-hwjq-p385`, etc.) safely on `16.4.6` and run full end-to-end verification across static analysis, unit/SQL suites, production build, and live Playwright/stress checks.
- **Requirements:** R15 (plus cross-cutting R1–R14 verification)
- **Dependencies:** U1–U9
- **Files:**
  - `package.json`
  - `package-lock.json`
  - `next.config.ts` (if `experimental.agentUpgrade` cleanup applies)
- **Approach:**
  1. Per `KTD9`, update `next` and `eslint-config-next` explicitly from `16.4.3` to `16.4.6` (clean lockfile sync) so patched Image Optimization and self-hosted SSR/cache behavior are active without taking minor `16.5.0` churn inside this remediation diff.
  2. Re-run `AGENTS.md`-mandated check on `node_modules/next/dist/docs/` diffs if any 16.4.6 API notes changed, then run the full Verification Contract against temporary test DB `qa_stress_db` (dropped cleanly afterward).
- **Test scenarios:**
  - `Test expectation: none -- dependency security bump verified by full build, audit check, and Verification Contract regression suite.`
- **Verification:** `npm run check`, `npm run format:check`, `npm run test:unit`, `npm run build`, and `getUpgradeAssessment('16.4.6', 'security')` report zero vulnerabilities and clean exit codes.

---

## Verification Contract

| Verification Gate                               | Exact Repo Scope / Condition                                                                                                                                          | Pass Threshold                                                                                                                                                                                                                                                                                                                                        |
| :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, Lint & Node Tests                    | `npm run check` (`eslint --max-warnings=0`, `tsc --noEmit`, `node --test`)                                                                                            | `0` warnings, `0` errors, 100% test pass (including `admin-auth-hardening`, `rate-limit-proxy`, `password-worker`, `admin-upi-manual-approve` PG/PGlite, `purchase-concurrency`)                                                                                                                                                                      |
| Format Check                                    | `npm run format:check`                                                                                                                                                | `0` unformatted files                                                                                                                                                                                                                                                                                                                                 |
| Vitest UI & Hook Suite                          | `npm run test:unit`                                                                                                                                                   | All `tests/**/*.test.tsx` green (`admin-api-cache`, `admin-mobile-drawer`, `vps-origin`, `course-thumbnails`, `course-editor-conflict`, `checkout-coupon-ux`, `guest-auth-skip`)                                                                                                                                                                      |
| Production Build Portability                    | `npm run build` (`next build` + chunk scan)                                                                                                                           | Exits `0`; zero hardcoded `http://localhost:3000` origin checks inside compiled server route chunks                                                                                                                                                                                                                                                   |
| Existing E2E Verification Scripts               | `npm run test:purchase`, `npm run verify:release` (`npm run test:admin`, `npm run test:auth`, and `verify-auth-ui.mjs` subject to Deferred / Open Questions decision) | All applicable scripts pass (`/admin/login` auth UI check passes; legacy Supabase staging scripts migrated or excluded per resolved decision)                                                                                                                                                                                                         |
| Live Stress, Security & Playwright UX Benchmark | Temporary cloned DB (dropped afterward): security probe + 500-user chaos/burst behind Nginx (`--keepAliveTimeout 65000`) + Chromium `1440x900` & `390x844`            | `429` returned on brute-force `verify-admin-key`, `admin-direct-login`, and untrusted `x-real-ip` floods; `0` dropped sockets (`ECONNREFUSED`) across 500-burst; `/api/health` stays `< 150ms` `p95` during 50 simultaneous logins; `0` console/500 errors, `CLS = 0`, closed `#admin-drawer` untabbable, and `409` reload cleanly updates form state |

---

## Definition of Done

- All ten units (`U1`–`U10`) implemented cleanly within scope with no leftover debugging scripts, temporary databases, or dead-end experiments in the diff.
- New timestamped migration `backend/database/migrations/202612040037_settlement_and_coupon_hardening.sql` executes cleanly in PostgreSQL and PGlite while existing `0001`–`0036` files remain byte-for-byte unchanged.
- All automated checks in `Verification Contract` pass after the final code/dependency edit.
- Documentation and deployment configs (`deploy/nginx.conf`, `deploy/ecosystem.config.cjs`, `deploy/setup-vps.sh`, `docs/VPS-DEPLOYMENT-GUIDE.md`) match live behavior (`APP_URL`, `TRUSTED_PROXY=true`, `BCRYPT_WORKERS`, `next start --keepAliveTimeout 65000`).
