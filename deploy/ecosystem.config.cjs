/**
 * PM2 configuration for IndianXtrade Academy VPS deployment.
 * Uses single-instance fork mode so Next.js in-process caches (unstable_cache / revalidateTag) remain coherent.
 *
 * Keepalive & proxy notes:
 * - `--hostname 127.0.0.1` keeps Next.js strictly bound to loopback behind Nginx.
 * - `--keepAliveTimeout 65000` (65s) exceeds Nginx's default 60s upstream keepalive timeout.
 * - `TRUSTED_PROXY: "true"` pairs with Nginx forwarding X-Real-IP and X-Forwarded-Proto.
 * - `NEXT_PUBLIC_APP_URL` / `APP_URL`, `ADMIN_SECRET_KEY`, and database secrets are loaded by Next.js
 *   from `.env` at startup; export `APP_URL` in the shell if overriding `.env`.
 *
 * Start: pm2 start deploy/ecosystem.config.cjs
 */
module.exports = {
  apps: [
    {
      name: "indianxtrade-academy",
      script: "node_modules/next/dist/bin/next",
      args: "start --hostname 127.0.0.1 --port 3000 --keepAliveTimeout 65000",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "900M",
      min_uptime: "10s",
      max_restarts: 10,
      kill_timeout: 5000,
      env: {
        NODE_ENV: "production",
        PORT: "3000",
        UV_THREADPOOL_SIZE: "8",
        TRUSTED_PROXY: "true",
        BCRYPT_WORKERS: process.env.BCRYPT_WORKERS || "2",
        MAX_BCRYPT_QUEUE: process.env.MAX_BCRYPT_QUEUE || "64",
        ...(process.env.APP_URL ? { APP_URL: process.env.APP_URL } : {}),
      },
    },
  ],
};
