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

echo "=== 1/7 Installing system packages (curl, git, postgresql, nginx, certbot, ufw) ==="
apt-get update -y
apt-get install -y curl git ca-certificates gnupg postgresql postgresql-contrib nginx certbot python3-certbot-nginx ufw

echo "=== 2/7 Installing Node.js 22.x LTS and PM2 ==="
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
npm install -g pm2

echo "=== 3/7 Applying kernel socket backlog & Nginx file-descriptor tuning ==="
cat >/etc/sysctl.d/99-academy-tuning.conf <<'SYSCTL'
net.core.somaxconn = 2048
net.ipv4.tcp_max_syn_backlog = 2048
SYSCTL
sysctl -p /etc/sysctl.d/99-academy-tuning.conf

mkdir -p /etc/systemd/system/nginx.service.d
cat >/etc/systemd/system/nginx.service.d/limits.conf <<'LIMITS'
[Service]
LimitNOFILE=65535
LIMITS
systemctl daemon-reload

if [[ -f /etc/nginx/nginx.conf ]]; then
  sed -i -E 's/worker_connections[[:space:]]+[0-9]+;/worker_connections 2048;/' /etc/nginx/nginx.conf
  if ! grep -qE '^[[:space:]]*worker_rlimit_nofile[[:space:]]+' /etc/nginx/nginx.conf; then
    sed -i '0,/events[[:space:]]*{/s//worker_rlimit_nofile 65535;\n\nevents {/' /etc/nginx/nginx.conf
  else
    sed -i -E 's/worker_rlimit_nofile[[:space:]]+[0-9]+;/worker_rlimit_nofile 65535;/' /etc/nginx/nginx.conf
  fi
fi

echo "=== 4/7 Configuring isolated PostgreSQL database (${DB_NAME}) and role (${DB_USER}) ==="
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
  echo "=== 5/7 Generating starter .env file ==="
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
  if ! grep -q '^TRUSTED_PROXY=' "${APP_DIR}/.env"; then
    echo "TRUSTED_PROXY=true" >> "${APP_DIR}/.env"
  fi
  chmod 600 "${APP_DIR}/.env"
  echo "Created .env with secure generated secrets. Review and add Google/Razorpay/Resend/VdoCipher keys!"
else
  echo "=== 5/7 Existing .env found, keeping it unchanged ==="
fi

echo "=== 6/7 Installing npm dependencies, applying migrations & building production app ==="
npm ci
npm run db:migrate -- --apply
npm run db:verify
npm run build

echo "=== 7/7 Configuring Nginx, UFW firewall lockdown, and PM2 ==="
mkdir -p /var/cache/nginx/academy_thumbnails
chown -R www-data:www-data /var/cache/nginx/academy_thumbnails

cp "${APP_DIR}/deploy/nginx.conf" "/etc/nginx/sites-available/indianxtrade-academy"
sed -i "s|academy.indianxtrade.com|${DOMAIN}|g" "/etc/nginx/sites-available/indianxtrade-academy"
ln -sf "/etc/nginx/sites-available/indianxtrade-academy" "/etc/nginx/sites-enabled/indianxtrade-academy"
nginx -t
systemctl restart nginx

ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw deny 3000/tcp
ufw deny 5432/tcp
ufw --force enable

pm2 start "${APP_DIR}/deploy/ecosystem.config.cjs"
pm2 save
pm2 startup systemd -u root --hp /root || true

echo ""
echo "======================================================================"
echo "VPS Setup Complete!"
echo "Runtime & Security Checklist:"
echo "  1. Verify ${APP_DIR}/.env has:"
echo "       - NEXT_PUBLIC_APP_URL=https://${DOMAIN} (and APP_URL if set)"
echo "       - ADMIN_SECRET_KEY (strong 16+ char secret, auto-generated above)"
echo "       - TRUSTED_PROXY=true (enabled in ecosystem.config.cjs and .env)"
echo "       - Payment, email, Google OAuth, and VdoCipher keys"
echo "     Then apply migrations (if updated) and reload PM2:"
echo "       npm run db:migrate -- --apply && npm run env:check"
echo "       pm2 restart indianxtrade-academy --update-env"
echo "  2. Point DNS A record for ${DOMAIN} to this server IP, then issue SSL with HSTS:"
echo "       sudo certbot --nginx --hsts -d ${DOMAIN}"
echo "  3. Confirm port 3000 is bound only to 127.0.0.1 and blocked by UFW:"
echo "       sudo ufw status verbose"
echo "       ss -tlnp | grep 3000"
echo "  4. Add cron jobs & register webhooks per docs/VPS-DEPLOYMENT-GUIDE.md"
echo "======================================================================"
