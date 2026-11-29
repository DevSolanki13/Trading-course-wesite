# VPS Deployment Guide (Ubuntu + PostgreSQL, Zero Supabase)

Share this guide with whoever deploys the application onto the production Ubuntu VPS. All codebase migration work (Phases 1–4) and server automation templates (`deploy/`) are already included in the repository.

---

## 1. Prerequisites on the VPS

- **OS:** Ubuntu 22.04 LTS or 24.04 LTS (1–2 vCPU, 2 GB+ RAM recommended)
- **Domain:** An `A` DNS record pointing your domain (e.g., `academy.indianxtrade.com`) to the VPS Public IPv4 address.
- **Firewall (`ufw`):** Open ports `22` (SSH), `80` (HTTP), and `443` (HTTPS). Keep PostgreSQL port `5432` **closed** to the public internet.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

---

## 2. Clone & One-Command Server Bootstrap

SSH into the VPS and run:

```bash
sudo mkdir -p /var/www/indianxtrade-academy
sudo chown -R "$USER":"$USER" /var/www/indianxtrade-academy
git clone <YOUR_PRIVATE_REPO_URL> /var/www/indianxtrade-academy
cd /var/www/indianxtrade-academy

# Replace academy.indianxtrade.com with your real domain
sudo DOMAIN=academy.indianxtrade.com bash deploy/setup-vps.sh
```

What `deploy/setup-vps.sh` automates:

1. Installs Node.js 22 LTS, PostgreSQL, Nginx, Certbot, and PM2.
2. Creates the local `academy_db` database and `academy_user` role with `pgcrypto` enabled.
3. Generates `.env` from `.env.example` with strong random secrets (`AUTH_JWT_SECRET`, `RATE_LIMIT_SECRET`, `CRON_SECRET`, `ADMIN_SECRET_KEY`).
4. Runs `npm ci`, applies all 36 SQL migrations (`npm run db:migrate -- --apply`), verifies RLS/security (`npm run db:verify`), and runs `npm run build`.
5. Installs `deploy/nginx.conf` (preserving `X-Real-IP` and `X-Forwarded-Proto`) and starts the single-instance PM2 server (`deploy/ecosystem.config.cjs`).

> **Why single PM2 instance (`instances: 1`)?** Next.js ISR/on-demand revalidation caches stay consistent in memory without needing Redis. Only scale to cluster mode if you configure a shared Next.js cache handler.

---

## 3. Fill Environment Variables (`.env`)

Edit `/var/www/indianxtrade-academy/.env` and add your live service credentials:

| Variable                                                                      | Purpose                                                                           |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                                                         | `https://academy.indianxtrade.com` (locked origin for cookies, OAuth, and emails) |
| `PROJECT_STAGE`                                                               | `vps` (or `production`)                                                           |
| `ALLOW_INDEXING`                                                              | `false` on staging; set `true` when ready for Google Search (`robots.txt`)        |
| `DB_MODE`                                                                     | `postgres`                                                                        |
| `LOCAL_DEMO`                                                                  | `false`                                                                           |
| `ALLOW_MOCK_PAYMENTS` / `ALLOW_TEST_PAYMENTS`                                 | `false`                                                                           |
| `GOOGLE_OAUTH_CONFIGURED`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`         | Direct Google OAuth 2.0 credentials                                               |
| `PAYMENT_MODE`, `PAYMENT_PROVIDER`                                            | `upi` or `razorpay` (can also be toggled in Admin Settings)                       |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`           | Razorpay credentials                                                              |
| `UPI_PAYMENTS_ENABLED`, `UPI_COLLECTION_VPA`, `UPI_PAYEE_NAME`, ...           | Direct UPI / collector settings                                                   |
| `VDOCIPHER_API_SECRET`                                                        | DRM video playback                                                                |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (or `GMAIL_USER`, `GMAIL_APP_PASSWORD`) | Email verification, OTP, and receipts                                             |
| `OPERATIONS_ENABLED`                                                          | `true` (required for `/api/operations/run` worker)                                |
| `NOTIFICATION_DELIVERY_ENABLED`                                               | `true` (to send queued emails automatically)                                      |

After editing `.env`, verify and restart:

```bash
npm run env:check
pm2 restart indianxtrade-academy --update-env
```

---

## 4. Enable HTTPS (Let's Encrypt SSL)

Once your DNS `A` record resolves to the VPS IP:

```bash
sudo certbot --nginx -d academy.indianxtrade.com
```

Certbot automatically configures HTTPS and auto-renewal.

---

## 5. Set Up VPS Cron Jobs (Operations, Cleanup, Backups)

Open root crontab (`sudo crontab -e`) and add:

```cron
# 1. Background commerce, order expiry & notification worker every 2 minutes
*/2 * * * * . /var/www/indianxtrade-academy/.env && curl -fsS -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/operations/run > /dev/null 2>&1

# 2. Nightly cleanup of expired auth tokens, rate limits & stale playbacks (01:45 UTC)
45 1 * * * . /var/www/indianxtrade-academy/.env && psql "$DATABASE_URL" -f /var/www/indianxtrade-academy/deploy/cleanup-db.sql >> /var/log/academy-cleanup.log 2>&1

# 3. Nightly compressed PostgreSQL backup (02:15 UTC)
15 2 * * * cd /var/www/indianxtrade-academy && /bin/bash deploy/backup-db.sh >> /var/log/academy-backup.log 2>&1
```

_(Recommended: also sync `/var/backups/indianxtrade-academy/` off-VPS to S3 / Cloudflare R2 / Backblaze B2 via `rclone` or `aws s3 sync`.)_

---

## 6. Update External Dashboards

1. **Google Cloud Console (OAuth 2.0):**
   - Go to **APIs & Services → Credentials → OAuth 2.0 Client IDs**.
   - Add Authorized JavaScript origin: `https://academy.indianxtrade.com`
   - Add Authorized redirect URI: `https://academy.indianxtrade.com/auth/callback`
2. **Razorpay Dashboard:**
   - Go to **Webhooks → Add New Webhook**.
   - Webhook URL: `https://academy.indianxtrade.com/api/webhooks/razorpay`
   - Secret: Match `RAZORPAY_WEBHOOK_SECRET` in `.env`.
   - Events: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`.
3. **VdoCipher Dashboard:**
   - Whitelist `academy.indianxtrade.com` if domain restriction is enabled.

---

## 7. Create the First Admin Account & Smoke Test

1. Open `https://academy.indianxtrade.com/signup` in a browser and register the owner email, then verify the email link.
2. Promote that verified user to `admin` on the VPS:
   ```bash
   cd /var/www/indianxtrade-academy
   npm run admin:bootstrap -- --email owner@yourdomain.com --apply
   ```
3. Log in at `/admin/login`, enter `ADMIN_SECRET_KEY`, and **enroll TOTP MFA** (`aal2` is required for staff/admin security tools).
4. Run final verification checks on the VPS:
   ```bash
   npm run db:verify
   npm run ops:check
   curl -fsS https://academy.indianxtrade.com/api/health
   ```
