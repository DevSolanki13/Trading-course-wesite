![alt text](image.png)# IndianXTrade — Website & Admin Panel Guide

A complete meeting reference covering how the platform works end-to-end, its architecture, student experience, payment & video workflows, security protections, and everything managed through the Admin Panel.

---

## 1. Platform Overview

**IndianXTrade** is a full-stack Next.js trading education & course-selling platform built with:

- **Frontend:** Next.js App Router, React, TypeScript, custom CSS (`globals.css`, `admin.css`).
- **Backend / Database:** Next.js API Route Handlers (`app/api/*`, `backend/*`) backed by PostgreSQL (with local/VPS PostgreSQL support).
- **Video Hosting & DRM:** **VdoCipher** (direct browser-to-S3 upload + encrypted DRM & watermarked playback).
- **Payments:** Dual payment gateway support — **UPI QR / Direct UPI** (with bank SMS relay & manual verification) and **Razorpay** (with webhooks).
- **Authentication:** Email/password, Google OAuth (PKCE), MFA/2FA, device session management, and dedicated Admin Passkey verification (`/admin/login`, `/admin/security`).

---

## 2. How the Website Works (User & Student Flow)

### A. Public Storefront (`/`, `/courses`, `/courses/[slug]`, `/about`, `/contact`, `/[legal]`)

- **Landing & Catalogue:** Visitors browse published trading courses, filter/search courses, view pricing, GST/discounts, access duration, learning outcomes, and curriculum previews.
- **Free Preview Lessons:** Any lesson marked **Preview** (`is_preview`) and **Published** can be watched on `/learn/[slug]` without purchasing.
- **Announcements Ticker:** Active announcements (pinned/priority messages) appear on the student/public banner when configured by the admin.
- **Seasonal Theme (Diwali):** Header lights, hanging diyas, and greeting video automatically activate/deactivate based on the admin's scheduled window.

### B. Authentication & Device Protection (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/devices`)

- Students sign up or log in via Email/Password or Google OAuth.
- **Active Device Limit (`1` or `2`):** Configured in Admin Settings. If a student exceeds the allowed active devices, the oldest excess session is automatically signed out to prevent account sharing.
- **IP & Account Rate Limiting:** Login, signup, password reset, MFA, and guest video preview tokens are protected against brute-force/abuse with HTTP `429` rate limits.

### C. Checkout & Enrollment (`/checkout/[slug]`, `/checkout/status/[orderId]`, `/checkout/success`, `/indianxtrade-gateway/[orderId]`)

1. Student selects a course and optionally applies a **Coupon code**.
2. Backend computes authoritative totals (course price / sale price − coupon discount + GST if enabled) and creates an order snapshot.
3. Payment is processed via whichever provider the admin has enabled (**UPI** or **Razorpay**):
   - **UPI Mode:** Displays the Academy UPI QR/payment details; confirmed automatically via the **UPI Bank SMS Relay** (`/api/bank-feed/sms`) or manually verified/approved by an admin via UTR.
   - **Razorpay Mode:** Opens Razorpay checkout and confirms via Razorpay webhooks (`/api/webhooks/razorpay`).
4. Once paid, the student is enrolled automatically with the configured access period (days or months).

### D. Student Dashboard & Learning Workspace (`/dashboard`, `/dashboard/orders`, `/account`, `/learn/[slug]/[lessonId]`)

- **My Courses & Explore:** Students see enrolled courses, remaining access duration, and other available courses.
- **Video Player:** Plays VdoCipher DRM-protected videos with dynamic watermarking.
- **Progress Tracking:** Tracks lesson completion and heartbeat progress.
- **Private Community Invite:** Qualifying paid learners see the private Telegram invite link (until its expiry date).
- **Billing & Refunds:** Students can view order history/receipts (`/dashboard/orders`) and submit refund requests if within the admin-configured refund window and watch-percentage limit.

---

## 3. How the Admin Panel Works (`/admin`)

### Access & Security

- Staff/Admins authenticate through `/admin/login` using **email/password + Admin Passkey** (or direct admin login).
- **Brute-force Protection:** Unauthenticated admin login/passkey checks are rate-limited (**15 attempts / IP per 15 min**).
- **Role-Based Access (`admin` vs `support`):**
  - **Admin (`admin`):** Full access to all workspace tabs (Overview, Courses, Students, Orders, UPI Payments, Refunds, Coupons, Announcements, Admins & Team, Settings, Profile).
  - **Support (`support`):** Limited to **Overview**, **Students**, **Orders**, **Refunds**, and **Profile & account** (cannot edit courses, coupons, UPI approvals, announcements, team, or settings).
- **No Internal Bottlenecks:** Once logged in, admins/staff have no internal rate limits slowing down course editing, video uploads, or UPI checks.

---

## 4. What the Admin Manages in Each Tab

### 1. **Overview** (`?view=overview`)

- High-level business metrics: total revenue, orders, course count, enrolled students, pending refunds, and course performance charts.

### 2. **Courses** (`?view=courses`) — _Admin only_

- Create, edit, publish, unpublish, archive, or delete draft courses.
- **Course Details Tab:**
  - Title, description, learning outcomes, target audience, prerequisites, level (`beginner` / `intermediate` / `advanced`), language.
  - **Pricing & Access:** Regular price (INR), optional sale price, access duration (days or months).
  - **Course Thumbnail:** Upload a custom image or choose fallback artwork, with a live **Course preview** card on the right.
  - **Optimistic Concurrency (`409 STALE_RECORD` protection):** Prevents accidental overwrites if two tabs/admins edit the same course simultaneously.
- **Curriculum Tab:**
  - Add, rename, reorder (drag & drop), and delete **Modules** and **Lessons**.
  - **Lesson Editor:**
    - Compact lesson rows showing lesson order/title with quick **Edit lesson** / **Delete** actions and **Published / Draft** status.
    - **Two-Way Video Input:**
      1. **Drag & Drop / Browse Upload (up to 5 GB):** Uploads directly from the browser to VdoCipher's S3 Accelerate storage (`Step 1/2: 0–100%`), then polls VdoCipher live (`Step 2/2: Queued → Processing → Ready` with elapsed timer) and shows an animated green tick when ready. Saving the lesson or module is locked until VdoCipher finishes processing.
      2. **Use Video ID:** Paste an existing VdoCipher Video ID and click **Check video status** (with live status toast feedback).
    - **Lesson Preview Sidebar:** Displays the video frame/poster specifically for the lesson currently being added or edited (or an empty **Lesson preview** box when none is active).
    - **Lesson Options:** Notes, downloadable/text resources, **Free Preview** toggle, and **Publish** toggle.

### 3. **Students** (`?view=students`)

- Search and inspect registered students.
- View each student's enrollments, orders, learning progress, and active logged-in devices.
- Grant/manage course access or review device sessions.

### 4. **Orders** (`?view=orders`)

- Search and filter orders by course, status, or student.
- Inspect payment attempts, order totals, applied coupons, GST snapshots, and refund records.

### 5. **UPI Payments** (`?view=payments`) — _Admin only_

- Dedicated queue for direct UPI transactions:
  - Check/verify UPI payment status.
  - Review unmatched bank credits from the bank SMS relay.
  - **Manual UTR Approval:** Approve a UPI payment by entering the verified UTR, confirmation amount, bank-checked confirmation, and reason (logged in audit trail).

### 6. **Refunds** (`?view=refunds`)

- Review student refund requests against the configured refund window (days) and watched-content percentage limit.
- Approve or reject refund requests with audit logging.

### 7. **Coupons** (`?view=coupons`) — _Admin only_

- Create, activate/deactivate, and manage discount coupons (percentage or flat discount, expiry, usage limits, course applicability).

### 8. **Announcements** (`?view=announcements`) — _Admin only_

- Create, edit, pin, prioritize, preview, and publish site-wide announcement ticker messages shown to students.

### 9. **Admins & Team** (`?view=team`) — _Admin only_

- Invite/add staff members (`admin` or `support` role) and manage team permissions.

### 10. **Settings** (`?view=settings`) — _Admin only_

- **Tax & Billing:** Business name, support email, billing address, GST toggle, GST rate (%), GSTIN.
- **Access & Refunds:** Active device limit (`1` or `2`), refund window (days), watched-content limit (%).
- **Official Community Links:** Public Telegram, Instagram, and Private Telegram invite URL + expiry date (shown only to enrolled buyers).
- **Seasonal Theme (Diwali):** Toggle Diwali theme On/Off and schedule start/end date & time.
- **Checkout Payment Method:** Switch active checkout gateway between **UPI** and **Razorpay** without redeploying code.

### 11. **Profile & Account** (`?view=profile`)

- Manage the signed-in admin/staff member's own account details, password, and **Admin Passkey** (`/admin/security`).

---

## 5. Security & Reliability Highlights (Good Talking Points for the Meeting)

- **DRM & Anti-Piracy:** Videos are hosted on VdoCipher (Widevine/FairPlay DRM + dynamic watermarking) and never exposed as raw downloadable `.mp4` links to students.
- **Session & Device Control:** Enforces `1–2` active devices per student account; oldest sessions are automatically logged out.
- **Strict Content Security Policy (CSP):** Nonce-based scripts, locked `connect-src` / `frame-src` / `img-src`, preventing XSS and unauthorized third-party requests.
- **Server-Side Authoritative Pricing:** Course prices, coupon discounts, and GST are always calculated on the server—client tampering cannot alter order totals.
- **Audit Logging & Optimistic Locking:** Critical admin actions (UPI manual approvals, course updates, video uploads, settings changes) are audited, and concurrent course edits are protected against accidental overwrites.
