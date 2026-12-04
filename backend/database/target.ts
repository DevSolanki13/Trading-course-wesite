import { readFileSync } from "node:fs";
import type { Environment } from "../config/environment.ts";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function readCaCertificate(env: Environment, database: URL) {
  const caPath = env.DATABASE_CA_CERT_PATH || database.searchParams.get("sslrootcert");
  if (!caPath) return undefined;
  try {
    const ca = readFileSync(caPath, "utf8");
    if (!ca.includes("-----BEGIN CERTIFICATE-----")) throw new Error();
    return ca;
  } catch {
    throw new Error("INVALID_DATABASE_CA_CERTIFICATE");
  }
}

function stripSslParams(database: URL) {
  for (const key of ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"])
    database.searchParams.delete(key);
}

export function isSupabaseTarget(env: Environment = process.env): boolean {
  if (env.DB_MODE === "postgres") return false;
  try {
    const database = new URL(env.DATABASE_URL ?? "");
    const project = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return (
      project.hostname.endsWith(".supabase.co") &&
      (database.hostname.endsWith(".supabase.co") ||
        database.hostname.endsWith(".pooler.supabase.com"))
    );
  } catch {
    return false;
  }
}

/** Refuse a connection to a different Supabase project without printing credentials. */
export function verifyStagingTarget(env: Environment = process.env) {
  if (env.PROJECT_STAGE !== "staging") throw new Error("STAGING_REQUIRED");
  let database: URL;
  let project: URL;
  try {
    database = new URL(env.DATABASE_URL ?? "");
    project = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  } catch {
    throw new Error("INVALID_DATABASE_OR_PROJECT_URL");
  }
  const reference = project.hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
  if (project.protocol !== "https:" || project.username || project.password)
    throw new Error("INVALID_SUPABASE_TARGET");
  if (!reference || !["postgres:", "postgresql:"].includes(database.protocol)) {
    throw new Error("INVALID_SUPABASE_TARGET");
  }
  const direct = database.hostname === `db.${reference}.supabase.co`;
  const pooled =
    database.hostname.endsWith(".pooler.supabase.com") &&
    decodeURIComponent(database.username) === `postgres.${reference}`;
  if (!direct && !pooled) throw new Error("DATABASE_PROJECT_MISMATCH");
  if (pooled && database.port === "6543") throw new Error("SESSION_POOLER_REQUIRED_USE_PORT_5432");
  const sslmode = database.searchParams.get("sslmode") ?? "";
  if (
    database.searchParams.get("uselibpqcompat") === "true" ||
    ["disable", "allow", "prefer", "no-verify"].includes(sslmode)
  )
    throw new Error("VERIFIED_DATABASE_TLS_REQUIRED");
  const ca = readCaCertificate(env, database);
  stripSslParams(database);
  return {
    connectionString: database.toString(),
    ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    connectionTimeoutMillis: 15000,
  };
}

/**
 * Resolve PostgreSQL target for either Supabase staging or standalone VPS
 * PostgreSQL without requiring Vercel linking files.
 */
export function resolveDatabaseTarget(env: Environment = process.env) {
  if (isSupabaseTarget(env) && env.PROJECT_STAGE === "staging") {
    return verifyStagingTarget(env);
  }
  let database: URL;
  try {
    database = new URL(env.DATABASE_URL ?? "");
  } catch {
    throw new Error("INVALID_DATABASE_URL");
  }
  if (!["postgres:", "postgresql:"].includes(database.protocol)) {
    throw new Error("INVALID_DATABASE_URL");
  }
  const isLoopback = LOOPBACK_HOSTS.has(database.hostname);
  const sslmode = database.searchParams.get("sslmode") ?? "";
  if (!isLoopback) {
    if (
      database.searchParams.get("uselibpqcompat") === "true" ||
      ["disable", "allow", "prefer", "no-verify"].includes(sslmode)
    )
      throw new Error("VERIFIED_DATABASE_TLS_REQUIRED");
  }
  const ca = isLoopback ? undefined : readCaCertificate(env, database);
  stripSslParams(database);
  const useSsl =
    (!isLoopback && (sslmode === "require" || sslmode === "verify-full" || !!ca)) ||
    (!isLoopback && env.PROJECT_STAGE === "production");
  return {
    connectionString: database.toString(),
    ssl: useSsl ? { rejectUnauthorized: true, ...(ca ? { ca } : {}) } : (false as const),
    connectionTimeoutMillis: 15000,
  };
}

export function safeDatabaseError(error: unknown) {
  const err = error as { code?: unknown; message?: unknown } | null | undefined;
  const code = err?.code ?? err?.message;
  return typeof code === "string" && /^[A-Z0-9_]{3,80}$/.test(code)
    ? code
    : "DATABASE_OPERATION_FAILED";
}
