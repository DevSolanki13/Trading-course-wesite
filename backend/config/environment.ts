/** Pure validation, shared by the application and operator scripts. Never return secret values. */
export type Environment = Record<string, string | undefined>;
export type ConfigurationCheck = {
  service: string;
  configured: boolean;
  missing: string[];
  invalid: string[];
};

const required = {
  supabase: [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ],
  database: ["DATABASE_URL"],
  video: ["VDOCIPHER_API_SECRET", "VDOCIPHER_TEST_VIDEO_ID"],
  email: ["RESEND_API_KEY", "RESEND_FROM_EMAIL", "PROVIDER_TEST_EMAIL"],
  google: ["GOOGLE_OAUTH_CONFIGURED"],
} as const;

export type Service = keyof typeof required;

export function configuredValue(value: string | undefined): boolean {
  const text = value?.trim();
  return !!text && !/^(your[-_ ]|replace|example|change[-_ ]?me|<)/i.test(text);
}

export function isHttpsUrl(value: string | undefined): boolean {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function checkConfiguration(service: Service, env: Environment): ConfigurationCheck {
  let missing: string[] = required[service].filter((key) => !configuredValue(env[key]));
  const invalid: string[] = [];
  if (service === "video") {
    const hasBunny =
      configuredValue(env.BUNNY_STREAM_LIBRARY_ID) && configuredValue(env.BUNNY_STREAM_API_KEY);
    if (hasBunny) {
      missing = [];
    }
  }
  if (service === "google") {
    const hasDirectGoogle =
      configuredValue(env.GOOGLE_CLIENT_ID) && configuredValue(env.GOOGLE_CLIENT_SECRET);
    const hasSupabaseGoogle =
      configuredValue(env.NEXT_PUBLIC_SUPABASE_URL) &&
      configuredValue(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    if (!hasDirectGoogle && !hasSupabaseGoogle) {
      missing.push("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
    }
  }
  if (
    (service === "supabase" || (service === "google" && env.NEXT_PUBLIC_SUPABASE_URL)) &&
    env.NEXT_PUBLIC_SUPABASE_URL &&
    !isHttpsUrl(env.NEXT_PUBLIC_SUPABASE_URL)
  ) {
    invalid.push("NEXT_PUBLIC_SUPABASE_URL must be an HTTPS project URL");
  }
  if (service === "database" && env.DATABASE_URL) {
    try {
      const url = new URL(env.DATABASE_URL);
      if (!["postgres:", "postgresql:"].includes(url.protocol))
        invalid.push("DATABASE_URL must be a PostgreSQL URL");
    } catch {
      invalid.push("DATABASE_URL must be a PostgreSQL URL");
    }
  }
  if (service === "email") {
    for (const key of ["RESEND_FROM_EMAIL", "PROVIDER_TEST_EMAIL"]) {
      if (env[key] && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(env[key]!))
        invalid.push(`${key} must be a plain email address`);
    }
  }
  if (service === "google" && env.GOOGLE_OAUTH_CONFIGURED !== "true")
    invalid.push("GOOGLE_OAUTH_CONFIGURED must be true after dashboard configuration");
  return { service, configured: !missing.length && !invalid.length, missing, invalid };
}

export function readiness(env: Environment): ConfigurationCheck[] {
  return (Object.keys(required) as Service[]).map((service) => checkConfiguration(service, env));
}
