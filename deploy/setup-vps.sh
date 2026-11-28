#!/usr/bin/env bash
set -euo pipefail

# Bootstrap Ubuntu 22.04 / 24.04 VPS for IndianXtrade Academy (Standalone PostgreSQL + Node 22 + Nginx + PM2).
# Run as root or with sudo on a fresh Ubuntu VPS inside the project root:
#   sudo DOMAIN=academy.indianxtrade.com bash deploy/setup-vps.sh

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run as root (e.g. sudo DOMAIN=academy.indianxtrade.com bash deploy/setup-vps.sh)" >&2
  exit 1
fi

DOMAIN="${DOMAIN:-academy.indianxtrade.com}"
APP_DIR="$(pwd)"
DB_NAME="${DB_NAME:-academy_db}"
DB_USER="${DB_USER:-academy_user}"
DB_PASS="${DB_PASS:-$(openssl rand -hex 20)}"

echo "=== 1/6 Installing system packages (curl, git, postgresql, nginx, certbot) ==="
apt-get update -y
apt-get install -y curl git ca-certificates gnupg postgresql postgresql-contrib nginx certbot python3-certbot-nginx

echo "=== 2/6 Installing Node.js 22.x LTS and PM2 ==="
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
npm install -g pm2

echo "=== 3/6 Configuring isolated PostgreSQL database (${DB_NAME}) and role (${DB_USER}) ==="
systemctl enable --now postgresql
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASS}' BYPASSRLS;
  END IF;
END
\$\$;
SQL

if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1; then
  sudo -u postgres createdb -O "${DB_USER}" "${DB_NAME}"
fi
sudo -u postgres psql -d "${DB_NAME}" -c "CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION ${DB_USER};"

if [[ ! -f "${APP_DIR}/.env" ]]; then
  echo "=== 4/6 Generating starter .env file ==="
  cp "${APP_DIR}/.env.example" "${APP_DIR}/.env"
  AUTH_SECRET="$(openssl rand -hex 32)"
  RATE_SECRET="$(openssl rand -hex 32)"
  CRON_SECRET_VAL="$(openssl rand -hex 32)"
  ADMIN_KEY_VAL="$(openssl rand -hex 24)"
  sed -i "s|NEXT_PUBLIC_APP_URL=.*|NEXT_PUBLIC_APP_URL=https://${DOMAIN}|g" "${APP_DIR}/.env"
  sed -i "s|DATABASE_URL=.*|DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}|g" "${APP_DIR}/.env"
  sed -i "s|AUTH_JWT_SECRET=.*|AUTH_JWT_SECRET=${AUTH_SECRET}|g" "${APP_DIR}/.env"
  sed -i "s|RATE_LIMIT_SECRET=.*|RATE_LIMIT_SECRET=${RATE_SECRET}|g" "${APP_DIR}/.env"
  sed -i "s|CRON_SECRET=.*|CRON_SECRET=${CRON_SECRET_VAL}|g" "${APP_DIR}/.env"
  sed -i "s|ADMIN_SECRET_KEY=.*|ADMIN_SECRET_KEY=${ADMIN_KEY_VAL}|g" "${APP_DIR}/.env"
  chmod 600 "${APP_DIR}/.env"
  echo "Created .env with secure generated secrets. Review and add Google/Razorpay/Resend/VdoCipher keys!"
else
  echo "=== 4/6 Existing .env found, keeping it unchanged ==="
fi

echo "=== 5/6 Installing npm dependencies, applying migrations & building production app ==="
npm ci
npm run db:migrate -- --apply
npm run db:verify
npm run build

echo "=== 6/6 Configuring Nginx and PM2 ==="
cp "${APP_DIR}/deploy/nginx.conf" "/etc/nginx/sites-available/indianxtrade-academy"
sed -i "s|academy.indianxtrade.com|${DOMAIN}|g" "/etc/nginx/sites-available/indianxtrade-academy"
ln -sf "/etc/nginx/sites-available/indianxtrade-academy" "/etc/nginx/sites-enabled/indianxtrade-academy"
nginx -t
systemctl reload nginx

pm2 start "${APP_DIR}/deploy/ecosystem.config.cjs"
pm2 save
pm2 startup systemd -u root --hp /root || true

echo ""
echo "======================================================================"
echo "VPS Setup Complete!"
echo "Next manual steps:"
echo "  1. Fill payment, email, Google OAuth, and VdoCipher keys in ${APP_DIR}/.env"
echo "     then run: pm2 restart indianxtrade-academy --update-env"
echo "  2. Point DNS A record for ${DOMAIN} to this server IP, then issue SSL:"
echo "     sudo certbot --nginx -d ${DOMAIN}"
echo "  3. Add cron jobs & register webhooks per docs/VPS-DEPLOYMENT-GUIDE.md"
echo "======================================================================"
