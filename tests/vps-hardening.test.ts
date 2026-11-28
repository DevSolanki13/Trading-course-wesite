import { test } from "node:test";
import assert from "node:assert/strict";
import { operationsAuthorized, operationsEnabled } from "../backend/operations/policy.ts";
import { localDemoEnabled } from "../backend/purchase/mode.ts";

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
