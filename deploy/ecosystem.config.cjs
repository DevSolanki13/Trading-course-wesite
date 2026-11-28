/**
 * PM2 configuration for IndianXtrade Academy VPS deployment.
 * Uses single-instance fork mode so Next.js ISR/on-demand caches remain consistent.
 * Start: pm2 start deploy/ecosystem.config.cjs
 */
module.exports = {
  apps: [
    {
      name: "indianxtrade-academy",
      script: "node_modules/next/dist/bin/next",
      args: "start --hostname 127.0.0.1 --port 3000",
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
      },
    },
  ],
};
