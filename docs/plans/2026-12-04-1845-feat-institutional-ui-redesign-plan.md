---
title: Full-Site Institutional Media Terminal & Precision Academy UI Redesign - Plan
type: feat
date: 2026-12-04
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Full-Site Institutional Media Terminal & Precision Academy UI Redesign - Plan

## Goal Capsule

- **Objective:** Replace every neon-green, glowing, and informal visual element across all 27 App Router routes and 17 stylesheets with a cohesive **Institutional Media Terminal + Precision Academy** interface (inspired by `app.realvision.com` and `joinfingrad.com`) so learners and staff experience high-trust financial credibility without changing any underlying UX, route, backend API, or business feature.
- **Means:** Centralize flat matte Dark Slate (`#0B1120` / `#0F172A` canvas, `#162032` / `#1E293B` elevated cards) and Crisp Light Mode (`#FFFFFF` / `#F8FAFC` surfaces, `#0F172A` navy ink) tokens with Warm Gold/Amber (`#D97706` / `#F59E0B`) and Cobalt (`#3B82F6`) indicator accents in `frontend/styles/globals.css` (`KTD1`), eliminate all 149 hardcoded `#00df8f` / `#00b975` / `.hero-glow` / glowing `box-shadow` declarations (`KTD2`), redesign the landing page hero, course track cards, curriculum showcase, and persona fit matrix (`KTD3`), and apply the unified token system across storefront, auth/passkey, checkout/gateway/receipts, student video player/dashboard, and admin panels (`KTD4`–`KTD8`).
- **Authority hierarchy:** Product Contract requirements (`R1`–`R12`) govern user-visible layout, contrast, zero-neon polish, and strict feature preservation; Planning Contract decisions (`KTD1`–`KTD8`) govern styling architecture and component refactoring; existing behavioral unit suites (`tests/*.test.*`) and DOM accessibility contracts (`#courses`, `#about`, `#faq`, `inert`, `aria-describedby`) remain strictly intact.
- **Delivery profile:** One cohesive redesign pull request executed across dependency-ordered token, landing, storefront, auth, commerce, student, admin, and verification waves (`U1`–`U8`).
- **Stop conditions:** Zero `#00df8f`, `#00b975`, `.hero-glow`, or glowing `box-shadow` remnants remain across `frontend/` and `app/`, all 27 routes render cleanly in both Dark Slate and Crisp Light modes at desktop (`1440px`) and mobile (`390px`), and all static checks, unit tests, and Playwright UI checks pass.

---

## Product Contract

### Summary

This plan delivers a complete visual redesign of the IndianXtrade Academy website across every public, authenticated, checkout, learning, and administrative page using the **Institutional Media Terminal + Precision Academy** aesthetic. It preserves 100% of existing application functionality — authentication (student Google/Email, passkey-only `/admin/login`), checkout (UPI/Razorpay, coupons, receipts), video learning (VdoCipher player, progress, resources), and admin workspace (course editor `409` recovery, announcements, refunds, passkey rotation) — while transforming the look from neon-green dark terminal styling into a calm, authoritative, zero-glow financial education platform.

### Problem Frame

Competitor benchmarking against `mastersunion.org/pgd-in-capital-markets-and-trading`, `joinfingrad.com`, and `app.realvision.com` revealed that the current UI undermines institutional trust. Across 17 stylesheets and multiple inline-styled components, 149 hardcoded neon-green (`#00df8f`, `#00b975`), `.hero-glow`, gradient button, and glowing `box-shadow` styles give the storefront and dashboards a promotional crypto/signal-group appearance. On the landing page (`frontend/pages/home-page.tsx`), handwritten sticky notes (`Caveat`), floating ticker marquees, and generic habit/candlestick filler blocks obscure concrete curriculum value instead of presenting clear program tracks, deliverables, and risk-aware credibility.

### Requirements

**Global Token & Zero-Neon Foundation**

- R1. Define authoritative semantic CSS design tokens in `frontend/styles/globals.css` for **Matte Dark Slate** (`--background: #0b1120`, `--surface: #0f172a`, `--raised: #162032`, `--elevated: #1e293b`, `--foreground: #f8fafc`, `--muted: #94a3b8`, `--line: rgba(148, 163, 184, 0.16)`) and **Crisp Light Mode** (`--background: #f8fafc`, `--surface: #ffffff`, `--raised: #f1f5f9`, `--foreground: #0f172a`, `--muted: #475569`, `--line: #e2e8f0`) with zero radial glows.
- R2. Enforce flat, matte primary buttons across every surface: solid `#ffffff` background with `#0f172a` text in Dark Slate mode and solid `#0f172a` background with `#ffffff` text in Light Mode, with flat hover darkening and zero glowing `box-shadow` or gradient fills; reserve Warm Gold/Amber (`#d97706` / `#f59e0b`) and Cobalt (`#3b82f6`) strictly for category tags, live indicators, and active states.
- R3. Eliminate every hardcoded `#00df8f`, `#00b975`, `rgba(0, 223, 143, ...)`, `.hero-glow`, and green neon inline style across all 17 CSS stylesheets and all TSX components so theme switching (`data-theme="dark" | "light"`) works uniformly everywhere.

**Landing Page & Storefront Redesign**

- R4. Redesign `frontend/pages/home-page.tsx` and `frontend/styles/landing.css` into the **Real Vision × FinGrad** architecture while preserving all existing anchor IDs (`#courses`, `#about`, `#faq`), `site_content` dynamic Admin bindings (`heroTitle`, `heroAccent`, `heroDescription`, `teachingTitle`, `teachingDescription`, `testimonials`), `EnrollButton`, and `CourseCard`:
  - Replace `.hero-glow`, `HeroAnnotations` (`AnnotatedChart`, `TeacherNotes`), and `FloatingCardMarquee` with an **Executive Split Hero** pairing editorial serif typography (`Newsreader`) + factual trust bar (`12-Month Access · Structured Hindi Modules · Interactive Live Q&A Track`) on the left with a static **Featured Program Snapshot** media-terminal card on the right.
  - Add client-side track filter pills (`All Programs`, `Beginner`, `Advanced + Live Q&A`) above `#courses` alongside structured FinGrad-style side-by-side comparison cards showing clear level/language badges, bulleted deliverables, tabular lesson/duration metrics, pricing, and flat `Explore Course` CTAs.
  - Replace the vague `"Small steps today"` / candlestick habit block with **"Who Should Enroll"** persona fit cards and a **4-Pillar Curriculum Breakdown** (_Market Structure & Liquidity_, _Institutional Price Action_, _Position Sizing & Risk Rules_, _Trade Review & Live Q&A_).
  - Restyle `.why-section`, confirmed testimonials, `#faq`, and `SiteFooter` with hairline matte slate/white borders, subtle amber numerals, and formal educational/risk disclosure presentation.
- R5. Restyle storefront pages (`/courses`, `/courses/[slug]`, `/about`, `/contact`, `/[legal]`), announcement ticker (`announcement-ticker.css`), and optional seasonal Diwali accents (`diwali.css` using muted amber/gold instead of neon green) to share identical institutional card, typography, and flat button standards.

**Authentication, Checkout & Transactional Flows**

- R6. Restyle `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/confirm`, `/auth/devices`, and the passkey-only `/admin/login` terminal (`auth.css`, `auth-form.tsx`, `admin-direct-terminal.tsx`) to use crisp matte slate/white containers, flat high-contrast inputs, and matte primary buttons with zero green glow shadows, preserving all error banners, password toggles, Google OAuth, and passkey validation behavior.
- R7. Restyle `/checkout/[slug]`, `/checkout/status/[orderId]`, `/checkout/success`, `/indianxtrade-gateway/[orderId]`, `/pay/demo/[orderId]`, `/dashboard/orders`, and `/dashboard/orders/[orderId]/receipt` (`purchase.css`, `payment-gateway.css`, `payment-fireworks.css`) with institutional banking-grade clarity, tabular invoice figures, flat status badges, and accessible `couponError` alerts while preserving every UPI/Razorpay/coupon verification behavior.

**Student Learning & Admin Workspaces**

- R8. Restyle the Student Dashboard (`student-dashboard.tsx`, `student-explore-panel.tsx`, `student-dashboard.css`) and Video Learning Player (`purchase-player.tsx`, `curriculum-sidebar.tsx`, `player-controls.tsx`, `video-learning.css`, `learning.css`, `page-loading.tsx`) in the **Real Vision theater aesthetic**: deep matte slate player chrome, clean tabular progress meters, warm amber active lesson indicators (`3px` flat border/dot instead of glowing green shadows), and crisp mobile bottom navigation bar styling.
- R9. Restyle the Admin Workspace (`admin-workspace.tsx`, `admin-profile-panel.tsx`, `team-panel.tsx`, `overview-panel.tsx`, `course-editor.tsx`, `admin.css`, `admin-shared.css`) cleanly onto the unified token palette while keeping mobile drawer `inert` / focus restoration, `409 STALE_RECORD` reload recovery, dirty tracking, and passkey rotation 100% functional.

**Behavioral & Accessibility Preservation**

- R10. Preserve all existing route paths, API calls, form field names, ARIA attributes (`role="alert"`, `aria-describedby`, `aria-hidden`, `inert`, `aria-current="page"`), smooth scrolling (`Courses` -> `#courses`), and existing Vitest/Playwright selectors or update selectors cleanly only when intentional landing structure evolves.
- R11. Maintain `0px` horizontal overflow across `390px` mobile viewports, `>= 40px–44px` interactive touch targets, WCAG AA text contrast in both Dark Slate and Crisp Light modes, and crisp visual hierarchy across `1440px` desktop screens.
- R12. Verify that non-neon token replacement leaves zero regressions across automated Node, Vitest, lint, typecheck, and production Next.js builds.

### Success Criteria

- Running a repository search across `frontend/` and `app/` for `#00df8f`, `#00b975`, `0, 223, 143`, and `hero-glow` returns **0 matches**.
- Landing page (`/`) displays the Split Executive Hero + Featured Program Card, interactive track filter + structured `#courses` cards, "Who Should Enroll" + 4-Pillar Curriculum Breakdown, clean principles, FAQ, and institutional footer in both Dark Slate and Crisp Light themes with zero glowing shadows.
- All 27 Next.js routes render with zero console/runtime errors, zero horizontal overflow at `390x844`, and preserved auth, checkout, student video playback, and admin `409`/passkey workflows.
- `npm run check`, `npm run format:check`, `npm run test:unit`, and `npm run build` exit cleanly with `0` errors and `0` warnings.

### Scope Boundaries

- **In Scope:** Full visual redesign of global CSS tokens, 17 stylesheets, landing page sections/components, storefront subpages, auth & `/admin/login` screens, checkout/gateway/receipt views, student dashboard & video player chrome, admin dashboard chrome, and corresponding UI/visual test updates.
- **Not In Scope / Non-Goals:**
  - Modifying database schemas, SQL migrations, API route contracts, payment settlement logic, coupon rules, or authentication security behavior.
  - Adding unrequested SaaS features (comments, forums, AI chatbots, user-generated feeds).
  - Re-adding neon green highlights, blurred glow backdrops, or gradient buttons anywhere.

### Deferred / Open Questions

- **Default First-Visit Theme (`Dark Slate` vs `Crisp Light`):** Plan defaults to **Matte Dark Slate** (`#0b1120` / `#0f172a` matching `app.realvision.com`'s media-terminal feel) with instant toggle to **Crisp Light Mode** (`#ffffff` / `#f8fafc` matching `joinfingrad.com`); can be flipped in `ThemeToggle` + `app/layout.tsx` before merging if your client prefers Light Mode first.
- **Diwali Seasonal Overlay Visuals:** `diwali.css` / `header-lights.css` will be re-tuned from neon green to muted warm gold (`#d97706`) so toggling seasonal decor in Admin remains functional without clashing with the institutional palette.

### Sources

- Competitive Analysis: `mastersunion.org/pgd-in-capital-markets-and-trading`, `joinfingrad.com`, `app.realvision.com`, Zerodha Varsity, Wall Street Prep, QuantInsti EPAT.
- Codebase CSS & Route Inventory: 27 `app/**/page.tsx` routes, 17 files in `frontend/styles/*.css`, 7 pages in `frontend/pages/*.tsx`, and 34 Vitest suites in `tests/*.test.tsx`.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Single Authoritative Token Layer in `globals.css`:** Consolidate all theme surfaces (`--background`, `--surface`, `--raised`, `--elevated`, `--foreground`, `--muted`, `--subtle`, `--line`), flat primary CTA tokens (`--cta-bg`, `--cta-fg`, `--cta-hover`), and semantic accent tokens (`--accent: #3b82f6` / `#2563eb`, `--amber: #f59e0b` / `#d97706`, `--accent-ink`) inside `frontend/styles/globals.css` `:root` and `:root[data-theme="light"]`, removing conflicting `.button-primary` overrides across `brand.css` and `landing.css`.
  - **Rationale:** Duplicate `.button-primary` definitions across `globals.css`, `brand.css`, and `landing.css` caused inconsistent hover/glow styling; one cascade source keeps every button flat and uniform.

- KTD2. **Sweep-Remove All Hardcoded Neon Literals & Glow Shadows:** Replace all 149 occurrences of `#00df8f`, `#00b975`, `rgba(0, 223, 143, ...)`, and decorative `box-shadow: 0 0 ...` glows across all 17 CSS files and TSX inline styles (`student-explore-panel.tsx`, `admin-direct-terminal.tsx`, `admin-profile-panel.tsx`, `team-panel.tsx`, `admin-workspace.tsx`, `purchase-player.tsx`, `player-controls.tsx`) with CSS variables (`var(--amber)`, `var(--accent)`, `var(--cta-bg)`, `var(--line)`).
  - **Rationale:** Relying only on root variable updates leaves 140+ hardcoded `#00df8f` rules untouched; explicit token replacement guarantees zero neon leaks in light or dark mode.

- KTD3. **Compose Landing Page With Static Institutional Cards Instead of Decorative Animations:** Replace hero `.hero-glow`, `HeroAnnotations` (`AnnotatedChart`, `TeacherNotes`), and `FloatingCardMarquee` in `frontend/pages/home-page.tsx` with a split-grid hero hosting a static **Featured Program Snapshot Card**, interactive level filter pills above `CourseCard` (`#courses`), "Who Should Enroll" persona cards, and a 4-pillar curriculum grid, keeping `HeroAnnotations` source files safely unreferenced or simplified rather than breaking imports elsewhere.
  - **Rationale:** Directly delivers the Real Vision × FinGrad executive aesthetic while cutting hero visual noise and keeping zero layout shift (`CLS = 0`).

- KTD4. **Keep Editorial Serif (`Newsreader`/`Fraunces`) + Sans (`Manrope`) + Monospace (`IBM Plex Mono`) Font Pairing:** Retain already-bundled local variable fonts (`Fraunces Variable`, `Newsreader`, `Manrope Variable`, `IBM Plex Mono`) with `tabular-nums` enforced on pricing, duration badges, dashboard KPIs, and order tables.
  - **Rationale:** Avoids external font CDN latency while giving headlines an editorial institutional presence aligned with Masters' Union and financial publications.

- KTD5. **Unified Card & Input Grammar Across Auth, Checkout & Gateway:** Re-theme `auth.css`, `purchase.css`, `payment-gateway.css`, `payment-fireworks.css`, and `admin-direct-terminal.tsx` onto `--surface` / `--raised` cards with crisp `1px solid var(--line)` borders, 2px cobalt keyboard focus rings (`:focus-visible`), and clean muted status pills (`#d97706` pending, `#16a34a` settled — non-neon).
  - **Rationale:** Payment and login screens carry the highest user anxiety; clean contrast and zero flashy gradients build checkout trust.

- KTD6. **Real Vision Media-Theater Treatment for Video Learning & Student Dashboard:** Apply `#0b1120` deep slate player backdrop, `#162032` curriculum sidebar cards, thin warm amber (`#f59e0b`) active lesson border + progress bar fill (flat, zero `box-shadow` blur), and consistent mobile bottom-nav contrast across `student-dashboard.css`, `video-learning.css`, `learning.css`, and `student-explore-panel.tsx`.
  - **Rationale:** Video lessons feel most polished in a calm, low-glare slate theater matching `app.realvision.com`.

- KTD7. **Strict Preservation of Existing Logic, A11y & Tests:** Make purely presentational JSX/CSS updates without altering API fetch URLs, form `name` attributes, validation messages, `inert` / `aria-hidden` attributes, `409 STALE_RECORD` handling, or route structures.
  - **Rationale:** Zero behavioral regressions across backend/payment/auth guarantees already verified in the codebase.

- KTD8. **Automated Zero-Neon Grep Gate + Cross-Theme Playwright Audit:** Add a verification gate scanning `frontend/` and `app/` for banned neon hex/glow patterns plus Chromium Playwright checks in both Dark Slate and Crisp Light modes (`1440x900` and `390x844`) after final production build.
  - **Rationale:** Prevents accidental leftovers in rarely visited modals or mobile media queries.

### High-Level Technical Design

```mermaid
flowchart TB
  T[globals.css Root Tokens: Matte Dark Slate + Crisp Light + Flat CTAs] --> S1[Storefront CSS: landing.css, brand.css, announcement-ticker.css, diwali.css]
  T --> S2[Auth & Commerce CSS: auth.css, purchase.css, payment-gateway.css]
  T --> S3[Workspace CSS: student-dashboard.css, video-learning.css, learning.css, admin.css, admin-shared.css]
  S1 --> P1[Landing Split Hero + Filterable Courses + Curriculum Pillars + Storefront Subpages]
  S2 --> P2[Login/Signup + Passkey /admin/login + Checkout/UPI/Receipts]
  S3 --> P3[Student Theater Dashboard + VdoCipher Player + Admin Workspace]
```

### System-Wide Impact

- **All 27 Routes Styled Uniformly:** Every route under `app/` inherits updated `:root` tokens from `globals.css` (`app/layout.tsx`) and updated module stylesheets without changing route handlers or SSR data loading.
- **No Database or API Impact:** Zero SQL migrations, repository changes, or API payload changes; Admin `site_content` and `courses` data render identically inside the redesigned components.
- **Test Harness Alignment:** Existing Vitest tests (`catalogue-page`, `checkout-form`, `checkout-coupon-ux`, `admin-mobile-drawer`, `course-editor-conflict`, `billing-loading`, `upi-payment-panel`, etc.) remain compatible because form fields, labels, headings, and ARIA contracts are preserved.

### Risks & Dependencies

- **Risk — Specificity Wars Across Overlapping Stylesheets:** `globals.css`, `brand.css`, and `landing.css` previously defined competing `.button-primary` and `.card` styles. Cleaning overrides during `U1`–`U2` avoids cascading regressions across subpages.
- **Risk — Contrast Failures in Crisp Light Mode:** Inline dark-mode colors (`color: "#03170c"`, hardcoded `rgba(255,255,255,0.08)`) in TSX files break readability in Light Mode. Auditing inline `style={{ ... }}` objects across `frontend/components/` mitigates this completely.
- **Risk — Breaking Landing/Checkout Selectors in Tests:** Removing `FloatingCardMarquee` or restructuring hero markup could affect existing Vitest or Playwright queries if test IDs/aria-labels aren't preserved; running `npm run test:unit` after each unit prevents drift.

### Operational / Rollout Notes

- Single frontend-only release diff; requires zero new environment variables, zero database migrations, and zero VPS Nginx/PM2 config changes.

---

## Implementation Units

| U-ID | Title                                                               | Primary Files Touched                                                                                                                                                                                                                                                                                                                                                                                                  | Depends On |
| :--- | :------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| U1   | Global Token System, Flat Buttons & Shared Chrome                   | `frontend/styles/globals.css`, `frontend/styles/brand.css`, `frontend/components/site-header.tsx`, `frontend/components/site-footer.tsx`, `frontend/components/course-card.tsx`, `frontend/components/theme-toggle.tsx`, `app/layout.tsx`                                                                                                                                                                              | —          |
| U2   | Landing Page Redesign ("Masterclass Theater" × FinGrad)             | `frontend/pages/home-page.tsx`, `frontend/styles/landing.css`, `frontend/components/enroll-button.tsx`, `frontend/components/faq.tsx`, `tests/landing-redesign.test.tsx` (create)                                                                                                                                                                                                                                      | U1         |
| U3   | Storefront Subpages, Announcement Ticker & Diwali Token Cleanup     | `frontend/pages/catalogue-page.tsx`, `frontend/pages/course-detail-page.tsx`, `frontend/pages/about-page.tsx`, `frontend/pages/contact-page.tsx`, `frontend/pages/legal-page.tsx`, `frontend/styles/announcement-ticker.css`, `frontend/styles/diwali.css`, `frontend/styles/header-lights.css`, `tests/catalogue-page.test.tsx`                                                                                       | U1         |
| U4   | Auth Screens & Passkey `/admin/login` Re-Theme                      | `frontend/styles/auth.css`, `frontend/pages/auth-page.tsx`, `frontend/components/auth-form.tsx`, `frontend/components/admin/admin-direct-terminal.tsx`, `app/auth/devices/page.tsx`                                                                                                                                                                                                                                    | U1         |
| U5   | Checkout, UPI Gateway, Status & Receipt Re-Theme                    | `frontend/styles/purchase.css`, `frontend/styles/payment-gateway.css`, `frontend/styles/payment-fireworks.css`, `frontend/components/purchase-checkout.tsx`, `frontend/components/upi-payment-panel.tsx`, `app/indianxtrade-gateway/[orderId]/page.tsx`, `app/checkout/status/[orderId]/page.tsx`, `app/checkout/success/page.tsx`, `app/dashboard/orders/page.tsx`, `app/dashboard/orders/[orderId]/receipt/page.tsx` | U1         |
| U6   | Student Dashboard & Real Vision Video Player Re-Theme               | `frontend/styles/student-dashboard.css`, `frontend/styles/video-learning.css`, `frontend/styles/learning.css`, `frontend/components/student-dashboard.tsx`, `frontend/components/student/*`, `frontend/components/purchase-player.tsx`, `frontend/components/player/*`, `frontend/components/page-loading.tsx`                                                                                                         | U1         |
| U7   | Admin Workspace & Management Panels Re-Theme                        | `frontend/styles/admin.css`, `frontend/styles/admin-shared.css`, `frontend/components/admin/admin-workspace.tsx`, `frontend/components/admin/admin-profile-panel.tsx`, `frontend/components/admin/team-panel.tsx`, `frontend/components/admin/overview-panel.tsx`, `frontend/components/admin/course-editor.tsx`                                                                                                       | U1         |
| U8   | Zero-Neon Audit Gate, Full Unit/Build Check & Dual-Theme Playwright | `package.json` (verify scripts only if needed), `tests/*`                                                                                                                                                                                                                                                                                                                                                              | U2–U7      |

### U1. Global Token System, Flat Buttons & Shared Chrome

- **Goal:** Establish the unified **Matte Dark Slate** and **Crisp Light Mode** CSS design-token foundation, clean flat `.button-primary` / `.button-secondary` primitives (zero glow/gradient), and matching `SiteHeader`, `SiteFooter`, and `CourseCard` components.
- **Requirements:** R1, R2, R3, R10, R11
- **Dependencies:** None
- **Files:**
  - `frontend/styles/globals.css`
  - `frontend/styles/brand.css`
  - `frontend/components/site-header.tsx`
  - `frontend/components/site-footer.tsx`
  - `frontend/components/course-card.tsx`
  - `frontend/components/theme-toggle.tsx`
  - `app/layout.tsx`
- **Approach:**
  1. Per `KTD1`, update `:root` (`dark` default) and `:root[data-theme="light"]` in `frontend/styles/globals.css` with exact slate/navy surfaces (`#0b1120`, `#0f172a`, `#162032`, `#1e293b` dark; `#f8fafc`, `#ffffff`, `#f1f5f9` light), hairline borders (`--line`), flat primary CTA variables (`--cta-bg`, `--cta-fg`, `--cta-hover`), and subtle amber (`--amber`) / cobalt (`--accent`) semantic tokens.
  2. Remove all `#00df8f` fallbacks and glowing `box-shadow` styles in `globals.css` and `brand.css`; consolidate `.button-primary` and `.button-secondary` rules cleanly without duplicate overrides.
  3. Update `SiteHeader`, `SiteFooter`, and `CourseCard` styles so cards use `1px solid var(--line)` hairline borders, rectangular `16:9` thumbnails, clean badges (`Beginner`/`Advanced`, `Hindi`), tabular monospace pricing (`tabular-nums`), and flat CTAs while keeping `<a href="/#courses">` smooth scrolling intact.
- **Patterns to follow:** Existing `data-theme` attribute switching in `frontend/components/theme-toggle.tsx` and `app/layout.tsx`.
- **Test scenarios:**
  - _Happy path:_ Switching `ThemeToggle` updates `document.documentElement.dataset.theme` cleanly between `dark` and `light`, rendering matte Slate vs Crisp Light tokens across `SiteHeader`, `CourseCard`, and `SiteFooter`.
  - _Edge case:_ No `#00df8f` or `#00b975` remains inside `globals.css` or `brand.css`.
- **Verification:** `npm run lint` and `npm run typecheck` pass; visual check confirms flat zero-glow buttons and crisp borders in both themes.

### U2. Landing Page Redesign ("Masterclass Theater" × FinGrad)

- **Goal:** Redesign the landing page (`/`) into an authoritative institutional experience inspired by `app.realvision.com` and `joinfingrad.com`, eliminating hero glow, sticky notes, floating marquee, and candlestick habit filler while keeping every route link and Admin `site_content` binding intact.
- **Requirements:** R3, R4, R10, R11
- **Dependencies:** U1
- **Files:**
  - `frontend/pages/home-page.tsx`
  - `frontend/styles/landing.css`
  - `frontend/components/enroll-button.tsx`
  - `frontend/components/faq.tsx`
  - `tests/landing-redesign.test.tsx` (create)
- **Approach:**
  1. Per `KTD3`, refactor `frontend/pages/home-page.tsx` hero to a clean two-column **Split Masterclass Hero**: left side renders eyebrow badge, editorial serif H1 (`heroTitle` / `heroAccent`), 2-line pitch (`heroDescription`), flat CTAs (`EnrollButton` + `View Syllabus` anchor to `#courses`), and 3-item factual trust strip; right side renders a static **Featured Program Snapshot Card** displaying published course track highlights, lesson/duration totals, and topic pills.
  2. Remove `.hero-glow`, `HeroAnnotations` (`AnnotatedChart`, `TeacherNotes`), and `FloatingCardMarquee` from `HomePage` so zero neon blur, handwritten stickers, or floating animations appear above the fold.
  3. Add a clean client wrapper around `#courses` providing level filter pills (`All Programs`, `Beginner`, `Advanced + Live Q&A`) above `CourseCard` plus concise track deliverables comparison cues (highlighting Live Q&A vs Self-Paced).
  4. Replace `StatsGrid`'s candlestick filler widget and bright green `.stat-green` card with **"Who Should Enroll"** persona cards and a **4-Pillar Curriculum Breakdown** (_Market Structure & Liquidity_, _Institutional Price Action_, _Position Sizing & Risk Rules_, _Trade Review & Live Q&A_) consuming `teachingTitle` / `teachingDescription`.
  5. Restyle `#why`, verified `testimonials`, `#faq`, and `.catalogue-note` in `frontend/styles/landing.css` with matte slate/white surfaces, `1px` borders, subtle Warm Amber section numbers, and zero `#00df8f`.
- **Execution note:** Add `tests/landing-redesign.test.tsx` verifying dynamic `site_content` rendering, `#courses` filter pills, preserved anchor IDs (`#courses`, `#about`, `#faq`), and absence of removed decorative elements.
- **Patterns to follow:** Server-component structure and `CourseCard` props in `frontend/pages/home-page.tsx`.
- **Test scenarios:**
  - _Happy path:_ Landing page renders published courses, splits hero into headline CTA + Featured Program Snapshot, and filters courses cleanly via `Beginner` / `Advanced` pills.
  - _Edge case:_ With empty optional `testimonials` or `genuineTestimonialsConfirmed: false`, testimonials stay hidden cleanly without broken layout spacing.
  - _Integration scenario:_ Clicking `View Syllabus` or header `Courses` scrolls to `#courses` without route change, and `EnrollButton` preserves logged-in vs guest target behavior.
- **Verification:** `tests/landing-redesign.test.tsx` passes via Vitest; `390x844` and `1440x900` render cleanly with zero overflow.

### U3. Storefront Subpages, Announcement Ticker & Diwali Token Cleanup

- **Goal:** Align all secondary public pages (`/courses`, `/courses/[slug]`, `/about`, `/contact`, `/[legal]`) and announcement/seasonal strips with the matte institutional palette.
- **Requirements:** R2, R3, R5, R10, R11
- **Dependencies:** U1
- **Files:**
  - `frontend/pages/catalogue-page.tsx`
  - `frontend/pages/course-detail-page.tsx`
  - `frontend/pages/about-page.tsx`
  - `frontend/pages/contact-page.tsx`
  - `frontend/pages/legal-page.tsx`
  - `frontend/styles/announcement-ticker.css`
  - `frontend/styles/diwali.css`
  - `frontend/styles/header-lights.css`
  - `tests/catalogue-page.test.tsx`
- **Approach:**
  1. Clean up syllabus accordions, curriculum module lists, metadata tags, and flat enroll CTAs in `course-detail-page.tsx`, `catalogue-page.tsx`, `about-page.tsx`, `contact-page.tsx`, and `legal-page.tsx` so every card uses `var(--surface)` / `var(--raised)` and `1px solid var(--line)`.
  2. Re-theme `announcement-ticker.css` (`--amber` subtle badge for important notices instead of neon green), `diwali.css`, and `header-lights.css` to muted warm gold (`#d97706`) without neon green/glows, preserving existing `tests/diwali-theme-validation.test.tsx` and `tests/announcement-ticker.test.tsx` assertions.
- **Patterns to follow:** `tests/catalogue-page.test.tsx` filter/restore behavior and `tests/announcement-ticker.test.tsx` contrast contracts.
- **Test scenarios:**
  - _Happy path:_ `/courses` search and filter works identically on restyled cards; `/courses/[slug]` displays clean accordion/module lists and flat primary CTA.
  - _Edge case:_ Active announcement ticker and optional Diwali decor preserve contrast and layout stability without glowing overlays.
- **Verification:** `tests/catalogue-page.test.tsx`, `tests/announcement-ticker.test.tsx`, and `tests/diwali-theme-validation.test.tsx` pass cleanly.

### U4. Auth Screens & Passkey `/admin/login` Re-Theme

- **Goal:** Give student authentication (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/confirm`, `/auth/devices`) and the passkey-only Admin Terminal (`/admin/login`) a crisp, matte institutional form design with zero neon glows or gradients.
- **Requirements:** R2, R3, R6, R10, R11
- **Dependencies:** U1
- **Files:**
  - `frontend/styles/auth.css`
  - `frontend/pages/auth-page.tsx`
  - `frontend/components/auth-form.tsx`
  - `frontend/components/admin/admin-direct-terminal.tsx`
  - `app/auth/devices/page.tsx`
- **Approach:**
  1. Per `KTD5`, replace all 8 `#00df8f` / `rgba(0, 223, 143, ...)` rules in `frontend/styles/auth.css` with `--line`, `--cta-bg`, `--accent` cobalt `:focus-visible` outlines, and clean matte card surfaces.
  2. Refactor inline `#00df8f` / gradient submit styling in `frontend/components/admin/admin-direct-terminal.tsx` (7 occurrences) onto clean semantic classes in `auth.css` matching the flat `--cta-bg` / `--cta-fg` primary button system in both Dark Slate and Crisp Light modes.
  3. Preserve every form input `name`, `role="alert"` error banner, eye toggle, Google OAuth button (`/login` & `/signup`), and passkey-only submission (`/api/auth/admin-passkey-login`) unchanged.
- **Test scenarios:**
  - `Test expectation: none -- pure styling and class extraction on auth views verified via existing auth/origin/UI Vitest suites and live Playwright login smoke.`
- **Verification:** `tests/google-oauth.test.tsx` and `tests/auth-provider.test.tsx` pass; `/login`, `/signup`, and `/admin/login` show crisp flat controls in dark and light themes.

### U5. Checkout, UPI Gateway, Status & Receipt Re-Theme

- **Goal:** Ensure every payment step (`/checkout/[slug]`, `/indianxtrade-gateway/[orderId]`, `/checkout/status/[orderId]`, `/checkout/success`, `/dashboard/orders`, and printable receipts) looks like a trustworthy institutional checkout desk with zero neon clutter.
- **Requirements:** R2, R3, R7, R10, R11
- **Dependencies:** U1
- **Files:**
  - `frontend/styles/purchase.css`
  - `frontend/styles/payment-gateway.css`
  - `frontend/styles/payment-fireworks.css`
  - `frontend/components/purchase-checkout.tsx`
  - `frontend/components/upi-payment-panel.tsx`
  - `app/indianxtrade-gateway/[orderId]/page.tsx`
  - `app/checkout/status/[orderId]/page.tsx`
  - `app/checkout/success/page.tsx`
  - `app/dashboard/orders/page.tsx`
  - `app/dashboard/orders/[orderId]/receipt/page.tsx`
- **Approach:**
  1. Audit and align `purchase.css`, `payment-gateway.css`, and `payment-fireworks.css` onto crisp matte `--surface` / `--raised` containers, tabular numeric alignment (`tabular-nums`) for line items, discounts, and INR totals, and muted non-neon status pills.
  2. Verify `PurchaseCheckout` and `UpiPaymentPanel` preserve `#ix-coupon`, `role="alert"` `couponError`, QR code high-contrast frame (always white quiet-zone around QR for reliable scanning even in Dark Slate!), copy buttons, and `"Check again"` polling feedback.
- **Test scenarios:**
  - _Happy path:_ Coupon errors, discount breakdowns, UPI QR quiet zone, and payment confirmation states render with clear contrast and tabular alignment in both Dark Slate and Crisp Light modes.
  - _Integration scenario:_ Existing `tests/checkout-coupon-ux.test.tsx`, `tests/purchase-checkout.test.tsx`, `tests/checkout-form.test.tsx`, `tests/upi-payment-panel.test.tsx`, `tests/checkout-status.test.tsx`, and `tests/payment-fireworks.test.tsx` remain 100% green.
- **Verification:** All existing checkout, UPI, and gateway Vitest files pass without assertion relaxation.

### U6. Student Dashboard & Real Vision Video Player Re-Theme

- **Goal:** Bring the full **Real Vision Media Theater** polish to the logged-in student dashboard, course catalog explorer, video lesson player, curriculum sidebar, and loading skeletons — eliminating all 108 neon occurrences across `student-dashboard.css`, `video-learning.css`, `student-explore-panel.tsx`, `player-controls.tsx`, `purchase-player.tsx`, and `page-loading.tsx`.
- **Requirements:** R2, R3, R8, R10, R11
- **Dependencies:** U1
- **Files:**
  - `frontend/styles/student-dashboard.css`
  - `frontend/styles/video-learning.css`
  - `frontend/styles/learning.css`
  - `frontend/components/student-dashboard.tsx`
  - `frontend/components/student/student-explore-panel.tsx`
  - `frontend/components/purchase-player.tsx`
  - `frontend/components/player/player-controls.tsx`
  - `frontend/components/player/curriculum-sidebar.tsx`
  - `frontend/components/page-loading.tsx`
- **Approach:**
  1. Per `KTD6`, replace all 50 neon rules in `student-dashboard.css` and 36 in `video-learning.css` (plus `learning.css` and skeleton accents in `page-loading.tsx`) with deep slate theater surfaces (`#0b1120` player frame, `#162032` sidebar/cards, `rgba(148, 163, 184, 0.16)` borders) and flat Warm Amber (`--amber`) / Cobalt (`--accent`) active lesson indicators and progress bars (zero blurred glows).
  2. Replace all 18 inline `#00df8f` references in `student-explore-panel.tsx`, 2 in `student-dashboard.tsx`, 2 in `purchase-player.tsx`, and 1 in `player-controls.tsx` with semantic CSS variables/classes so both Dark Slate and Crisp Light Mode remain legible everywhere.
  3. Preserve the fixed 4-column `.workspace-mobile-nav` bottom bar (`My courses`, `Explore`, `Billing`, `Profile`) and `handleSelectView` course-clearing behavior intact.
- **Test scenarios:**
  - _Happy path:_ Dashboard tabs, Explore catalog, video player controls, curriculum navigation, and mobile bottom bar render with matte contrast and zero neon in both themes.
  - _Integration scenario:_ Existing `tests/billing-loading.test.tsx`, `tests/billing-sync.test.tsx`, and learning UI flows pass cleanly.
- **Verification:** Zero `#00df8f` / `rgba(0, 223, 143` matches remain across `student-*` and `player/*` files; `tests/billing-loading.test.tsx` passes.

### U7. Admin Workspace & Management Panels Re-Theme

- **Goal:** Harmonize the Admin Workspace shell, drawer, profile/passkey panel, team instructions, overview metrics, and course editor onto the flat matte slate/white token system while keeping all recent `409`, `inert`, and passkey-rotation workflows intact.
- **Requirements:** R2, R3, R9, R10, R11
- **Dependencies:** U1
- **Files:**
  - `frontend/styles/admin.css`
  - `frontend/styles/admin-shared.css`
  - `frontend/components/admin/admin-workspace.tsx`
  - `frontend/components/admin/admin-profile-panel.tsx`
  - `frontend/components/admin/team-panel.tsx`
  - `frontend/components/admin/overview-panel.tsx`
  - `frontend/components/admin/course-editor.tsx`
- **Approach:**
  1. Update `admin.css` (6 occurrences) and `admin-shared.css` (3 occurrences) plus inline `#00df8f` accents in `admin-workspace.tsx`, `admin-profile-panel.tsx`, and `team-panel.tsx` to use clean `--accent`, `--amber`, and flat `--cta-bg` buttons with subtle `1px` borders.
  2. Preserve closed `#admin-drawer` `aria-hidden` + `inert` + delayed `visibility: hidden`, focus restoration, `CourseEditor` `"Reload latest version"` `409` recovery banner, dirty/photo-pending tracking, and Admin Passkey status/rotation cards untouched behaviorally.
- **Test scenarios:**
  - _Integration scenario:_ Existing `tests/admin-mobile-drawer.test.tsx`, `tests/course-editor-conflict.test.tsx`, `tests/course-thumbnails.test.tsx`, and `tests/admin-announcements.test.tsx` pass cleanly.
- **Verification:** All admin Vitest specs pass; zero neon tokens remain in `frontend/components/admin/*` and `frontend/styles/admin*.css`.

### U8. Zero-Neon Audit Gate, Full Unit/Build Check & Dual-Theme Playwright

- **Goal:** Verify that the complete redesign passes every static check, unit/integration suite, production build, zero-neon source scan, and headless Chromium verification in both Dark Slate and Crisp Light modes on desktop and mobile.
- **Requirements:** R1–R12
- **Dependencies:** U2, U3, U4, U5, U6, U7
- **Files:**
  - `tests/landing-redesign.test.tsx` (verified)
  - All modified files in `frontend/` and `app/`
- **Approach:**
  1. Run an automated source check across `frontend/` and `app/` confirming zero occurrences of `#00df8f`, `#00b975`, `0, 223, 143`, and `.hero-glow`.
  2. Run `npm run format:check`, `npm run check`, `npm run test:unit`, and `npm run build` (`next build`).
  3. Launch production preview against an isolated cloned DB (`qa_stress_db`, dropped afterward) and verify in Chromium Playwright (`1440x900` and `390x844`) across Dark Slate and Crisp Light themes: landing hero/cards/FAQ, `/courses/[slug]`, `/login`, `/admin/login`, `/dashboard`, and `/admin` (`0` console errors, `0` horizontal overflow, `CLS = 0`).
- **Test scenarios:**
  - `Test expectation: none -- cross-cutting visual, token-scan, build, and Playwright verification unit covering U1-U7.`
- **Verification:** All Verification Contract gates pass with zero errors and zero leftover neon/glow tokens.

---

## Verification Contract

| Verification Gate                  | Exact Repo Scope / Condition                                                                                                                                                          | Pass Threshold                                                                                           |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------- |
| Zero-Neon Source Audit             | Scan `frontend/` and `app/` (`*.css`, `*.ts`, `*.tsx`) for `#00df8f`, `#00b975`, `0, 223, 143`, and `hero-glow`                                                                       | `0` matches across all files                                                                             |
| Lint, Typecheck & Node Tests       | `npm run check` (`eslint --max-warnings=0`, `tsc --noEmit`, `node --test`)                                                                                                            | `0` warnings, `0` errors, 100% test pass                                                                 |
| Format Check                       | `npm run format:check` on modified files                                                                                                                                              | `0` unformatted files                                                                                    |
| Vitest UI Suite                    | `npm run test:unit` (all `tests/**/*.test.tsx` including `landing-redesign.test.tsx`)                                                                                                 | All test files pass (`0` skipped or relaxed assertions)                                                  |
| Production Build                   | `npm run build`                                                                                                                                                                       | Exits `0` cleanly on Next.js `16.4.6`                                                                    |
| Dual-Theme Playwright Visual Check | Chromium `1440x900` & `390x844` across Dark Slate & Crisp Light modes on `/`, `/courses`, `/courses/[slug]`, `/login`, `/admin/login`, `/checkout/[slug]`, `/dashboard`, and `/admin` | `0` console/page/5xx errors, `0px` horizontal overflow, `CLS = 0`, all primary buttons flat without glow |

---

## Definition of Done

- All eight units (`U1`–`U8`) are implemented across all 27 App Router routes and 17 stylesheets with zero neon-green or glowing shadow tokens remaining.
- Every existing feature — authentication, passkey-only `/admin/login`, checkout/coupons/UPI, VdoCipher learning player, mobile drawer `inert`, and `409` course recovery — works identically with preserved ARIA/form contracts.
- All automated checks in `Verification Contract` pass cleanly after the final edit.
