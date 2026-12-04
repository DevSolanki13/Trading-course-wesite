# Brutal End-to-End QA, Security, Stress (500 Users), Dual-Admin & UI/UX Audit Report

**Audit Date:** 2026-12-04  
**Scope:** Full-stack audit of authentication, authorization, student dashboard & classroom, checkout & payments, dual-admin collaboration, 500-user concurrency, security hardening, and Playwright browser UI/UX across Desktop (`1440x900`) and Mobile (`390x844`).  
**Constraint Compliance:** **Zero application code files were modified.** All load/race/UX tests ran against a temporary cloned PostgreSQL database (`qa_stress_db`), which was dropped immediately after testing (`academy_db` remains untouched; `git status -s` clean except this Markdown report).

---

## 1. Executive Verdict

| Category                                      | Status                               | Brutal Summary                                                                                                                                                                                                                                                                                                                                                             |
| :-------------------------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Core Student & IDOR Authorization**         | **Strong**                           | Cross-user order, PDF receipt, course learning, refund, and admin API IDORs all returned `403`/`404`. `Host`/`X-Forwarded-Host` OAuth poisoning is blocked.                                                                                                                                                                                                                |
| **Auth Rate-Limiting & Admin Bypass Surface** | **Critical Gaps (P0)**               | `verify-admin-key` and `admin-direct-login` have **zero rate limiting** (`25/25` brute-force guesses returned `401`, zero `429`), use non-constant-time `===`, and `X-Real-IP` spoofing bypassed `/api/auth/login` rate limiting across `65` attempts.                                                                                                                     |
| **500-User Concurrency & Event Loop**         | **Degraded Under Spike (P0/P1)**     | At `100` concurrent requests (`500` total across 5 waves), `0` dropped connections but latency spiked to **`p95: 4,960 ms` / `max: 6,967 ms`**. In a simultaneous `500`-connection burst on single-process `next start`, **`168 / 500` (`33.6%`) failed immediately with `ECONNREFUSED`**.                                                                                 |
| **Dual-Admin Optimistic Locking**             | **Backend Safe / UX Broken (P1)**    | SQL `FOR UPDATE` + `version` prevents silent overwrites (`200` + `409 STALE_RECORD`), but the UI provides **no Reload/Diff recovery button**, `admin-api.ts` caches `GET` responses for **60s** across admins, and multiple UX banners show misleading static messages.                                                                                                    |
| **Frontend Layout & Visual Polish**           | **Good Layout, Rough Edges (P1/P2)** | `CLS = 0` and `0` horizontal overflow on all tested guest, student, and all 13 admin tabs (`1440px` & `390px`), `0` broken images, and working `#courses` smooth scroll—but multiple interaction bugs (sticky `"Unsaved changes"` footer, stuck `"Device photo uploaded"` banner, unhelpful coupon error copy, closed mobile drawer focus leak, `Close` button offscreen). |

---

## 2. Test Environment & Verification Matrix

1. **Production Build Verified:** Built with `npx next build --webpack` cleanly (`exit code 0`, zero TypeScript/build failures).
2. **Isolated Database:** Cloned `academy_db` schema (all migrations) and live catalog/settings data (`1 site_settings`, `1 site_content`, `1 announcements`, `2 course_thumbnails`, `2 courses`, `8 modules`, `16 lessons`, `16 lesson_assets`, `16 purchase_lesson_content`, `2 coupons`) into temporary `qa_stress_db`, seeded `500` students (`100` enrolled with paid orders) + `2` admins, and dropped `qa_stress_db` at the end.
3. **Test Suites Executed:**
   - **Browser UX & Dual-Admin Suite (Playwright Chromium):** Guest routes (`/`, `/courses/basic-to-advance`, `/about`, `/contact`, `/login`, `/signup`), Student Dashboard + Classroom (`/dashboard`, `/learn/basic-to-advance`), Buyer Checkout (`/checkout/basic-to-advance`), and 2 concurrent Chromium Admins colliding on `Basic to Advance` + auditing all 13 Admin views on `1440x900` and `390x844`.
   - **500-User Chaos & Security Pen-Test Suite (`chaos_500_v2.mjs`):** Security boundary probes + 100-concurrency staggered 500-request wave + 500-simultaneous-burst wave + concurrent profile/checkout/admin races.
   - **Deep Interactive UX & Final Probe (`ux_feel_deep_check.mjs` & `final_probe_and_cleanup.mjs`):** Double-click submission guards, coupon flows, `#courses` scroll behavior, mobile tap targets, closed drawer accessibility, and direct UPI approval edge cases.

---

## 3. Security Breaches, Auth Holes & Configuration Traps

### [P0] 3.1 Unlimited Brute-Force on `admin-direct-login` & `verify-admin-key` (No Rate Limit + Plain `===`)

- **Evidence (Live Test Output):**
  - `25` rapid wrong guesses to `POST /api/auth/verify-admin-key` -> **25x `401` (`0` HTTP `429`)**
  - `25` rapid wrong guesses to `POST /api/auth/admin-direct-login` -> **25x `401` (`0` HTTP `429`)**
- **Exact Code Defect:**
  - In `backend/handlers/auth.ts:337-351` (`action === "admin-direct-login"`) and `backend/handlers/auth.ts:433-439` (`action === "verify-admin-key"`), `isValidAdminSecretKey(input.secretKey)` is called **without calling `await limit(...)`**.
  - In `backend/handlers/auth.ts:97-101`, `isValidAdminSecretKey` compares keys with plain `providedKey === configuredKey` instead of `crypto.timingSafeEqual`.
  - Worse, `admin-direct-login` (`backend/handlers/auth.ts:356-416`):
    - If `input.email` is omitted, logs into the **first** admin in `auth_list_staff`, or falls back to `process.env.PROVIDER_TEST_EMAIL || "devhsolanki2006@gmail.com"`.
    - **Auto-upserts `role: "admin"`** even if the account was not promoted (`lines 395-402`).
    - Grants **`aal: "aal2"` AND `mm_admin_key_verified=1`** without requiring a password or TOTP MFA (`lines 404-416`).
- **Required Fix & Why:**
  - Add strict `await limit(request, "admin-key", "", 5, 900)` (plus per-account cooldown) before checking `ADMIN_SECRET_KEY`.
  - Replace `===` with SHA-256 hashed `timingSafeEqual` in `isValidAdminSecretKey`.
  - Remove `admin-direct-login` auto-promotion and hardcoded fallback email, or gate `admin-direct-login` strictly behind `NODE_ENV !== "production"` / explicit `ENABLE_AGENT_DIRECT_LOGIN=true` disabled in production.

### [P0] 3.2 `X-Real-IP` / `X-Forwarded-For` Spoofing Bypasses Login Rate Limiter

- **Evidence (Live Test Output):**
  - `65` consecutive failed `POST /api/auth/login` requests rotating `x-real-ip: 198.51.100.x` across nonexistent emails returned **`65 / 65` HTTP `401` (`got429: false`)**.
- **Exact Code Defect (`backend/auth/http.ts:114-128`):**
  - Non-Vercel deployments (`process.env.VERCEL` unset, i.e., VPS) trust `request.headers.get("x-real-ip")` **and** `request.headers.get("x-forwarded-for")` directly from the request without verifying trusted proxy hops.
  - Line 127 builds the rate-limit key using `${action}:${subject ? "account" : address}:${subject.toLowerCase()}`—meaning when `subject` (email) is present, it skips the IP component in that call, and attackers sweeping passwords across accounts or rotating `x-real-ip` bypass per-IP throttling unless Nginx/Caddy forcibly overwrites `X-Real-IP` and blocks direct port `:3000` access.
- **Required Fix & Why:**
  - Always enforce an independent **IP/subnet rate-limit bucket** even when `subject` is provided (`limit(request, "login-ip", "", 30, 900)` + per-email limit).
  - Read client IP strictly from a single proxy-stripped header configured in VPS firewall/reverse-proxy (never accept arbitrary `x-real-ip` if the app port is directly reachable).

### [P1] 3.3 Admin MFA Bypass via Unsigned `mm_admin_key_verified=1` + Rate-Limit Gap

- **Evidence (`backend/auth/session.ts:193-202`):**
  - `privileged()` checks:
    ```ts
    const keyVerified = store.get("mm_admin_key_verified")?.value === "1";
    if (context.aal !== "aal2" && !keyVerified)
      throw new AuthError(403, "Verify an authenticator code to continue.", "MFA_REQUIRED");
    ```
  - Verified in live probes:
    - Unauthenticated `/api/admin/courses` -> `401`
    - `admin` with `aal1` & no key cookie -> `403`
    - `admin` with `aal2` & no key cookie -> `200` (valid TOTP MFA passes without key cookie)
  - However, because `mm_admin_key_verified` is an **unsigned static `"1"` string** and `/api/auth/verify-admin-key` had **0 rate limiting**, any compromised/phished `aal1` admin or support password could brute-force `ADMIN_SECRET_KEY` and completely skip TOTP MFA across all privileged routes.
- **Required Fix & Why:** Bind `mm_admin_key_verified` via HMAC signed against `sessionId + userId + exp` (not plain `"1"`), and keep strict rate limiting + `timingSafeEqual` on `verify-admin-key`.

### [P1] 3.4 Build-Time Inlining of `NEXT_PUBLIC_APP_URL` Breaks Server `sameOrigin()` & Cookie `Secure` Flag Across Environments

- **Evidence (Observed During Audit + Inspected `.next/server/chunks/*.js`):**
  - Compiled production server chunks (`1615.js`, `437.js`, `7882.js`) had `"http://localhost:3000"` **hard-baked into server bundles** by Webpack (`process.env.NEXT_PUBLIC_APP_URL`).
  - Even when spawning `next start --port 3022` with `NEXT_PUBLIC_APP_URL=http://127.0.0.1:3022`, `sameOrigin()` (`backend/auth/http.ts:16`) continued checking against inlined `"http://localhost:3000"` and rejected valid same-origin `POST` requests with **`403 ORIGIN_REQUIRED`** (`chaos_500_and_security.mjs` initial run).
  - Worse, cookie attributes in chunk `7882.js` compiled `secure: "http://localhost:3000".startsWith("https://") === true` (`false`!). If someone runs `next build` locally with `.env.local` and uploads `.next` to an HTTPS VPS, **`HttpOnly` session cookies lose the `Secure` attribute**, OR `sameOrigin()` rejects live traffic from the production domain!
- **Required Fix & Why:**
  - Never read `process.env.NEXT_PUBLIC_APP_URL` directly with static dot-notation in server security/cookie helpers (`backend/auth/http.ts`, cookie helpers). Use a server-only runtime variable (`APP_URL` / `SITE_URL`, or bracket access `process.env["NEXT_PUBLIC_APP_URL"]`) so `.next` server bundles always read the live runtime environment.

### [Passed] Verified Security Protections (Confirmed Working in Live Tests)

- **IDOR Checks:**
  - `GET /api/checkout/status/{otherUserOrder}` -> `404`
  - `GET /api/orders/{otherUserOrder}/document` -> `404`
  - `GET /api/purchase/order?id={otherUserOrder}` -> `404`
  - `GET /api/admin/courses` as student -> `403`
  - `GET /api/admin/staff` as student -> `403`
  - `POST /api/admin/operations` as student -> `403`
  - `POST /api/refunds` on another user's order -> `403`
- **JWT & Origin Checks:**
  - `alg: none` unsigned JWT -> `401`
  - Expired JWT -> `401`
  - Cross-origin `POST /api/auth/login` (`Origin: https://evil.com`) -> `403`
  - Unauthenticated `/api/operations/run` -> `401`
  - Forged `Host: evil-attacker.com` & `X-Forwarded-Host: evil-attacker.com` on `POST /api/auth/google` -> `200` with OAuth `redirect_uri` pinned to canonical configured origin (not poisoned host).
- **Concurrent Token Refresh (`5` simultaneous tabs):** All `5/5` parallel requests returned `200` cleanly.

---

## 4. Concurrency (500 Users), Race Conditions & Dual-Admin Stress Results

### 4.1 500-User Chaos Load Test (`chaos_500_v2.mjs`)

Workloads split across `500` active users: public pages (`/` and `/courses/basic-to-advance`), thumbnail streaming, student dashboard & orders, learning lesson completion/reads, coupon quotes, password logins (`bcryptjs`), `/api/auth/me`, `/api/announcements`, `/api/health`.

| Load Pattern                                           | Total Req |  Duration   | Status Breakdown                                           |            Dropped / Transport Errors             | Latency (`min` / `p50` / `p95` / `p99` / `max`)         |
| :----------------------------------------------------- | :-------: | :---------: | :--------------------------------------------------------- | :-----------------------------------------------: | :------------------------------------------------------ |
| **Wave 1: 100 Concurrent Workers (Sustained 500 req)** |   `500`   | `11,114 ms` | `450 x 200`, `50 x 400` _(expired `NIKHIL` coupon quotes)_ |                      **`0`**                      | `29` / `1,843` / **`4,960`** / `6,529` / **`6,967 ms`** |
| **Wave 2: 500 Instant Simultaneous Burst**             |   `500`   | `3,677 ms`  | `322 x 200`, `10 x 400`                                    | **`168` (`33.6%`) `fetch failed (ECONNREFUSED)`** | `154` / `2,068` / `3,588` / `3,664` / `3,674 ms`        |

**Root Causes Found:**

1. **Main-Thread Blocking via Pure-JS `bcryptjs` (`p95 ~5s–7s`):**
   - Because `bcryptjs` runs hashing synchronously/pure-JS on the single Node event loop thread (~80–120ms CPU per password login at cost `10`), `50` simultaneous password logins stall the event loop for ~`5 seconds`, inflating latencies for unrelated lightweight endpoints (`/api/health`, `/api/auth/me`, `/` SSR).
2. **Single-Process Node Listen Backlog Exhaustion (`168 / 500` `ECONNREFUSED`):**
   - A standalone `next start` Node HTTP listener without an upstream reverse-proxy queue (Nginx `proxy_pass` with keepalive/buffering) or Node cluster workers drops ~34% of TCP connections when 500 users hit simultaneously at once.
3. **Database Connection Pool Cap (`backend/database/postgres.ts:93`):**
   - `pg.Pool` is statically configured with `max: 25`, `connectionTimeoutMillis: 5000`, `statement_timeout: 10000`. Wait queue starts piling up once DB-heavy routes exceed 25 parallel queries.

**Required Fixes & Why:**

- Switch password hashing verification to native async worker-pool bindings (`argon2` or native `bcrypt` C++ addon) so password verification **never blocks the Node JS event loop**.
- Put **Nginx/Caddy** in front of Node (`keepalive`, `worker_connections >= 2048`, static/thumbnail caching) and/or run multiple Next.js instances behind Nginx upstream / PM2 cluster (keeping total DB `max * instances` within PostgreSQL `max_connections`).
- Consider caching short-lived public course/thumbnail reads with proper HTTP `ETag`/`Cache-Control` headers so `/api/course-thumbnails/*` and public catalog don't consume DB pool slots on traffic spikes.

### 4.2 Double-Click / Multi-Tab Race Conditions

1. **10 Simultaneous `PATCH /api/auth/profile` updates:** `10 / 10` returned `200` cleanly without DB deadlock.
2. **`5` Simultaneous `POST /api/purchase/create` for same buyer + course:**
   - **Result:** `4` returned `200` (all mapped to the same order ID `fcfd0616-278d-48c9-bef7-aed0f15d36fe`), while **`1` returned `503`** and logged:
     `Purchase operation failed: Error: Payment service unavailable (401). Check your saved order before retrying.`
   - **Why This Matters:** In live production, if a nervous buyer double-clicks or hits retry across two open checkout tabs, one request can fail with `503` instead of cleanly reusing the existing pending order or serializing per `(user_id, course_id)` lock. Also check why the external Razorpay/gateway check threw `401` (`RAZORPAY_KEY_ID`/`SECRET` test creds in `.env.local` vs UPI default).
3. **`admin_upi_manual_approve` SQL Fragility & `notification_outbox` `NULL` Body Crash (`P0/P1`):**
   - **Evidence (`final_probe_and_cleanup.mjs`):** Two simultaneous `POST /api/admin/upi-manual-approve` calls on a pending order missing `course_snapshot.title`/`slug` **both crashed with HTTP `500`**:
     `"null value in column \"body\" of relation \"notification_outbox\" violates not-null constraint"`.
   - **Exact Code Defect (`backend/database/migrations/202610310010_purchase_access.sql:132-133` & settlement outbox triggers):** SQL string concatenation `'Payment confirmed for ' || (o.course_snapshot->>'title') ... || (o.course_snapshot->>'slug')` omits `COALESCE(..., 'Course')`. In PostgreSQL, concatenating anything with `NULL` yields `NULL`, crashing the entire payment settlement transaction.
   - **Unit Consistency Risk (`confirmAmount`):** Passing rupees (`1999`) instead of paise (`199900`) returns `400 Confirmation amount does not match order amount`—API docs/admin UI must enforce clear paise vs INR conversion so support staff never hit ambiguous rejections.

### 4.3 Dual Concurrent Admins Working Together

- **Playwright Dual-Admin `course_save` Race (`brutal_ux_and_admin.mjs` & `ux_feel_deep_check.mjs`):**
  - Admin A and Admin B opened `Basic to Advance` at the same time (`version = N`).
  - Admin A saved -> succeeded (`200`), DB bumped `version` to `N + 1`, showed `"Changes saved."`.
  - Admin B clicked Save concurrently -> Backend `FOR UPDATE` + `version` check (`202611280033_payment_provider_toggle.sql:21-23`) **safely prevented lost update** and returned **`409 STALE_RECORD`**: `"This record changed. Reload it before saving."`
- **3 Collaborating-Admin UX Gaps Found:**
  1. **Zero One-Click Recovery (`adminBHasReloadButton: 0`):** When Admin B gets `409 STALE_RECORD`, `CourseEditor` (`frontend/components/admin/course-editor.tsx:64-66`) only displays an error `<p role="alert">`. There is no **"Reload latest version"** button (nor warning which fields changed), forcing Admin B to lose typed edits or navigate back to the list and re-open.
  2. **60-Second Cross-Admin Client Cache (`frontend/lib/admin-api.ts:11, 48-51`):** `ADMIN_CACHE_TTL_MS = 60_000`. If Admin A approves a UPI payment, edits a coupon, or toggles Diwali settings, and Admin B is already browsing `/admin` and switches tabs within 60 seconds, Admin B **sees stale cached data** until either Admin B clicks a mutating action or waits 60s (`clearAdminApiCache()` only clears the local browser's `Map`).
  3. **Duplicate / Non-Functional Deferred Endpoints (`backend/handlers/admin.ts:892-897`):** `reconcile`, `invoice-resend`, and `refund-process` still throw `503 Payment-provider processing and invoices are deferred until Phase 3 is connected.` (`PAYMENTS_DEFERRED`).
  4. **Stale Supabase Message in Production UI (`frontend/components/admin/settings-panel.tsx:87-91`):** Shows `"Diwali theme columns are missing in the database. Run backend/database/migrations/202611270032_diwali_theme_settings.sql in Supabase SQL Editor."`—obsolete wording now that the project is on VPS PostgreSQL (`academy_db`).

---

## 5. Brutal UI/UX, Flow & Real-User "Feel" Audit (Browser Tested)

### 5.1 What Already Feels Smooth & Clean (Verified)

- **Zero Layout Shift & Zero Horizontal Overflow:** Every guest route (`/`, `/courses/basic-to-advance`, `/about`, `/contact`, `/login`, `/signup`), student dashboard tab (`Courses`, `Explore`, `Billing`, `Account`), and **all 13 Admin views** (`Overview`, `Courses`, `Students`, `Orders`, `UPI payments`, `Refunds`, `Coupons`, `Announcements`, `Site content`, `Operations & audit`, `Admins & Team`, `Settings`, `Profile & account`) passed `CLS = 0` and `overflowDesktop: false`, `overflowMobile: false` (`390x844`).
- **Hero Navbar `Courses` Smooth Scroll Verified:** Clicking `Courses` on `/` scrolled smoothly from `y = 0` to `y = 1928` (`http://127.0.0.1:3000/#courses`) without navigating away.
- **Double-Click Submit Guard on Login (`auth-form.tsx:314-324`):** Rapidly double-clicking Sign In fired **only `1` `POST /api/auth/login`**, switched button to `"Please wait…"` disabled, and password show/hide toggle switched `type="password"` -> `type="text"` smoothly.

### 5.2 Brutal UX Bugs That Break Real-User Trust or Accessibility

| #        | Area / File                                                                          | Exact Observed Defect                                                                                                                                                                                                                                                                                              | Real User Impact                                                                                                                                                                        | Fix Needed                                                                                                                                                                                    |
| :------- | :----------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UX-1** | `frontend/components/admin/course-editor.tsx:787-794`                                | Footer **always** renders `"Unsaved changes — You have unpublished changes on this course."` immediately upon opening an untouched course **AND right after clicking `Save changes`** (even while `"Changes saved."` shows above!).                                                                                | Confuses admins into thinking their Save failed or edits were lost.                                                                                                                     | Track real dirty form state (`isDirty`), switch footer text to `"All changes saved"` / hide dot after save succeeds.                                                                          |
| **UX-2** | `frontend/components/admin/course-editor.tsx:517-521`                                | `{UPLOADED_THUMBNAIL.test(thumbnailUrl) && !uploadingThumbnail && <p role="status">Device photo uploaded. Save changes to apply it.</p>}` triggers whenever a saved course uses an uploaded `/api/course-thumbnails/...` URL—even when no new photo was uploaded and right after saving!                           | Admin sees permanent `"Save changes to apply it."` banner even after saving.                                                                                                            | Track a dedicated boolean `photoPendingSave` state set only inside `uploadThumbnail()` and cleared on successful save.                                                                        |
| **UX-3** | `frontend/components/admin/admin-workspace.tsx:357-364`                              | Mobile drawer `<aside id="admin-drawer" role="dialog" aria-modal="true">` stays mounted in DOM with `visibility: visible`, `ariaHidden: null`, `inert: false` when closed (`drawerOpen === false`). Note: `.admin-drawer-close` (`382`) was even detected by Playwright as `"visible, enabled, outside viewport"`. | Keyboard `Tab` users and screen readers traverse invisible off-screen drawer links while the drawer is closed; `[role="dialog"]` remains active in the accessibility tree at all times! | Add `aria-hidden={!drawerOpen}` and `inert={!drawerOpen}` (plus CSS `visibility: hidden` when `.is-open` is absent), or conditionally unmount/apply `hidden`.                                 |
| **UX-4** | `frontend/components/purchase-checkout.tsx` + `backend/handlers/purchase.ts:237-245` | Entering either an invalid coupon (`BADCODE`) **or** an expired coupon (`NIKHIL`, expired `2026-11-15`) displays: **`"Check your saved order or course configuration before retrying."`** (`code: INVALID_REQUEST`).                                                                                               | Terrible checkout UX—a buyer typing a typo promo code thinks the payment gateway/website is broken instead of seeing `"Invalid coupon code"` or `"This coupon expired on ..."`.         | Return clear domain coupon messages (`COUPON_INVALID`, `COUPON_EXPIRED`, `COUPON_LIMIT_REACHED`) from `purchase_quote_coupon` and surface `error.message` directly in `purchase.ts`.          |
| **UX-5** | `frontend/components/admin/course-manager.tsx:72-80`                                 | `open(id)` fetches `/api/admin/course?id=...` with **no button loading / `openingId` spinner**.                                                                                                                                                                                                                    | On slower networks, clicking `Edit` gives zero visual feedback until the fetch completes, tempting admins to click multiple times.                                                      | Add `openingId` state so `Edit` shows `"Opening…"` and disables duplicate clicks.                                                                                                             |
| **UX-6** | Landing `/` Performance & Network Behavior                                           | Initial cold page load on `/` took **`3,337 ms`** (`UX_AUDIT`), and guest `GET /api/auth/me` remained pending past 6s (`UX_DEEP_CHECK` prevented `networkidle`). Mobile also had small link targets `< 36px` height (`h: 28px`, `30px` on `390x844`).                                                              | Slow first impression on mobile data; tight tap targets hurt thumb ergonomics.                                                                                                          | Avoid firing `/api/auth/me` client fetch for guests if SSR already knows no `mm_access` cookie exists; bump mobile link tap area padding to `>= 40px` height; warm/cache SSR catalog cleanly. |
| **UX-7** | Active Promo Cleanup (`public.coupons`)                                              | `NIKHIL` in `coupons` is marked `active: true` even though `expires_at` (`2026-11-15T18:29:00.000Z`) already passed.                                                                                                                                                                                               | Dead promotion sits flagged `"Active"` in Admin Coupons UI unless filtered by expiry.                                                                                                   | Show an `"Expired"` status badge in `CouponsPanel` whenever `expires_at < now()` even if `active = true`, so admins aren't misled.                                                            |

---

## 6. Prioritized Implementation Checklist (Why & Where)

1. **P0 Security — Lock down Admin Key & Auth Rate Limiting (`backend/handlers/auth.ts`, `backend/auth/http.ts`, `backend/auth/session.ts`):**
   - Add `await limit(...)` on `verify-admin-key` and `admin-direct-login`; use `timingSafeEqual`.
   - Remove passwordless auto-promotion fallback in `admin-direct-login` for production.
   - Sign `mm_admin_key_verified` cookie with HMAC instead of `"1"`.
   - Fix `limit()` in `backend/auth/http.ts` so `login` always enforces an IP-tier limit alongside the per-email limit, and do not blindly accept spoofable `x-real-ip` from untrusted callers.
2. **P0 Reliability — Fix Runtime URL Config & Settlement Null-Body Guard:**
   - Replace compile-time `process.env.NEXT_PUBLIC_APP_URL` reads in `backend/auth/http.ts` and cookie helpers with runtime server config (`APP_URL` or bracket access) so production deployments never lock `sameOrigin()` or `Secure` cookies to build-time `localhost:3000`.
   - Wrap `course_snapshot->>'title'` and `'slug'` with `COALESCE(..., 'Course')` inside SQL settlement `notification_outbox` inserts (`202610310010_purchase_access.sql` & follow-up migrations) so `notification_outbox.body` can never fail `NOT NULL`.
   - Serialize concurrent `POST /api/purchase/create` per `(user_id, course_id)` or gracefully return the existing pending order on lock contention instead of throwing `503`.
3. **P0/P1 Performance — Handle 500 Concurrent Users Smoothly:**
   - Move password hashing off the single JS event loop (use `argon2` or native `bcrypt` addon instead of pure-JS `bcryptjs`) to eliminate 5-second event-loop stalls during login bursts.
   - Deploy behind Nginx/Caddy reverse proxy with HTTP connection pooling + Next.js cluster workers so 500-user bursts queue gracefully instead of returning `ECONNREFUSED`.
4. **P1 Dual-Admin & UX Polish:**
   - Add a **"Reload latest"** recovery button (preserving unsaved field diff where safe) on `409 STALE_RECORD` in `CourseEditor`.
   - Add a subtle `"Refresh"` / shorter TTL (`10–15s` or ETag/Focus revalidation) in `frontend/lib/admin-api.ts` so two collaborating admins see each other's updates sooner.
   - Fix `CourseEditor` hardcoded `"Unsaved changes"` footer (`lines 787-794`) and `"Device photo uploaded"` banner (`line 517`).
   - Add `aria-hidden={!drawerOpen}` and `inert={!drawerOpen}` to `<aside id="admin-drawer">` in `admin-workspace.tsx`.
   - Surface human-readable coupon error messages (`Invalid coupon`, `Coupon expired`) on Checkout (`purchase-checkout.tsx` + `backend/handlers/purchase.ts`).
   - Replace stale Supabase migration hint in `settings-panel.tsx:89` and wire/remove deferred `503` admin actions (`reconcile`, `invoice-resend`, `refund-process`) in `backend/handlers/admin.ts:892`.

---

## 7. Next.js Security Advisory Note (`AGENTS.md` Notice)

During `npx next build`, Next.js (`16.4.3`) flagged an available security upgrade recommendation. Because no code edits were permitted in this audit, Next.js was **not** modified. When ready to patch, run in a dedicated change:

```bash
npx next upgrade --agent=security
```
