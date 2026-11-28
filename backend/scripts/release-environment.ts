/** Synthetic runtime overrides shared by browser and performance verification. */
export function releaseEnvironment(origin: string): Record<string, string> {
  return {
    NEXT_PUBLIC_APP_URL: origin,
    PAYMENT_PROVIDER: "",
    RAZORPAY_KEY_ID: "",
    RAZORPAY_KEY_SECRET: "",
    RAZORPAY_WEBHOOK_SECRET: "",
    ALLOW_MOCK_PAYMENTS: "false",
    LOCAL_DEMO: "false",
    DB_MODE: "",
    PROJECT_STAGE: "local",
    AUTH_JWT_SECRET: "release-test-only-auth-secret-32chars",
    RATE_LIMIT_SECRET: "release-test-only-rate-secret-32chars",
    PAYMENT_MODE: "",
    NEXT_PUBLIC_PAYMENT_MODE: "",
    DEMO_PAYMENT_SECRET: "",
    DATABASE_URL: "",
    VDOCIPHER_API_SECRET: "",
    RESEND_API_KEY: "",
    GOOGLE_OAUTH_CONFIGURED: "false",
    OPERATIONS_ENABLED: "false",
    NOTIFICATION_DELIVERY_ENABLED: "false",
    CRON_SECRET: "",
  };
}
