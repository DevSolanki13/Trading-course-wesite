import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { operationsAuthorized, operationsEnabled } from "../backend/operations/policy.ts";
import { localDemoEnabled } from "../backend/purchase/mode.ts";

const loaderSource = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { shortCircuit: true, url: "test-mock://server-only" };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\\.[a-z0-9]+$/i.test(specifier) &&
    context.parentURL?.startsWith("file://")
  ) {
    const base = new URL(specifier, context.parentURL);
    for (const ext of [".ts", ".tsx", ".mjs", ".js"]) {
      const candidate = new URL(base.href + ext);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === "test-mock://server-only") {
    return { shortCircuit: true, format: "module", source: "export {};" };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`, import.meta.url);

test("operations worker runs in VPS production and staging when CRON_SECRET is strong", () => {
  const secret = "a".repeat(32);
  for (const PROJECT_STAGE of ["staging", "production", "vps"]) {
    const env = { OPERATIONS_ENABLED: "true", PROJECT_STAGE, CRON_SECRET: secret };
    assert.equal(operationsEnabled(env), true);
    assert.equal(operationsAuthorized(`Bearer ${secret}`, env), true);
    assert.equal(operationsAuthorized("Bearer wrong", env), false);
  }
  assert.equal(operationsEnabled({ OPERATIONS_ENABLED: "true", PROJECT_STAGE: "local" }), false);
});

test("VPS Postgres mode refuses implicit fallback to local demo database", () => {
  assert.equal(
    localDemoEnabled({ NODE_ENV: "development", DB_MODE: "postgres", LOCAL_DEMO: "true" }),
    false,
  );
  assert.equal(
    localDemoEnabled({ NODE_ENV: "production", PROJECT_STAGE: "vps", LOCAL_DEMO: "true" }),
    false,
  );
});

test("VPS proxy guard ignores client-supplied IP headers unless TRUSTED_PROXY is enabled", async () => {
  const { clientIp } = await import("../backend/auth/http.ts");
  const prevTrusted = process.env.TRUSTED_PROXY;
  const prevVercel = process.env.VERCEL;
  try {
    delete process.env.VERCEL;
    delete process.env.TRUSTED_PROXY;

    const req = new Request("http://localhost:3000/api/auth/login", {
      headers: {
        "x-real-ip": "203.0.113.44",
        "x-forwarded-for": "198.51.100.9",
      },
    });
    assert.equal(clientIp(req), "local");

    process.env.TRUSTED_PROXY = "true";
    assert.equal(clientIp(req), "203.0.113.44");
  } finally {
    if (prevTrusted === undefined) delete process.env.TRUSTED_PROXY;
    else process.env.TRUSTED_PROXY = prevTrusted;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});
