import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import type { Worker } from "node:worker_threads";
import bcrypt from "bcryptjs";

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

const { hashPassword, verifyPassword, shutdownPasswordPool, PasswordPoolOverloadError } =
  await import("../backend/auth/password.ts");
const { AuthError, failure } = await import("../backend/auth/http.ts");

const POOL_KEY = Symbol.for("academy.bcrypt-pool");
const prevWorkersEnv = process.env.BCRYPT_WORKERS;
const prevMaxQueueEnv = process.env.MAX_BCRYPT_QUEUE;

type InspectablePool = {
  size: number;
  slots: { index: number; worker: Worker; busy: boolean; dead: boolean }[];
  queue: unknown[];
};

function restoreEnv() {
  if (prevWorkersEnv === undefined) delete process.env.BCRYPT_WORKERS;
  else process.env.BCRYPT_WORKERS = prevWorkersEnv;

  if (prevMaxQueueEnv === undefined) delete process.env.MAX_BCRYPT_QUEUE;
  else process.env.MAX_BCRYPT_QUEUE = prevMaxQueueEnv;
}

afterEach(async () => {
  await shutdownPasswordPool();
  restoreEnv();
});

test("hashPassword produces $2b$12$ hashes and verifyPassword verifies both $2b$12$ and legacy $2b$10$ hashes", async () => {
  const password = "StrongPassword123!";
  const cost12Hash = await hashPassword(password, 12);
  assert.match(cost12Hash, /^\$2[aby]\$12\$/);
  assert.equal(await verifyPassword(password, cost12Hash), true);
  assert.equal(await verifyPassword("WrongPassword123!", cost12Hash), false);

  const legacyCost10Hash = await bcrypt.hash(password, 10);
  assert.match(legacyCost10Hash, /^\$2[aby]\$10\$/);
  assert.equal(await verifyPassword(password, legacyCost10Hash), true);
  assert.equal(await verifyPassword("WrongPassword123!", legacyCost10Hash), false);

  assert.equal(await verifyPassword("", cost12Hash), false);
  assert.equal(await verifyPassword(password, ""), false);
});

test("unexpected worker termination respawns replacement worker and resolves queued callers without hanging", async () => {
  process.env.BCRYPT_WORKERS = "1";
  process.env.MAX_BCRYPT_QUEUE = "16";

  const password = "CrashRecoveryPassword1!";
  const validHash = await hashPassword(password, 10);

  const pool = (globalThis as typeof globalThis & { [POOL_KEY]?: InspectablePool })[POOL_KEY];
  assert.ok(pool, "pool singleton should exist on globalThis");
  assert.equal(pool.size, 1);

  const firstWorker = pool.slots[0].worker;
  const inFlightPromise = verifyPassword(password, validHash);
  const queuedPromises = [
    verifyPassword(password, validHash),
    verifyPassword("WrongPassword", validHash),
    verifyPassword(password, validHash),
  ];

  // Terminate the active worker while one job is in-flight and three jobs are queued.
  await firstWorker.terminate();

  await assert.rejects(inFlightPromise, /exited unexpectedly/i);

  const queuedResults = await Promise.all(queuedPromises);
  assert.deepEqual(queuedResults, [true, false, true]);

  assert.notEqual(pool.slots[0].worker, firstWorker);
  assert.equal(pool.slots[0].dead, false);

  // Subsequent work continues smoothly on the respawned worker.
  assert.equal(await verifyPassword(password, validHash), true);
});

test("queueing beyond MAX_BCRYPT_QUEUE rejects overload immediately with 503 and Retry-After header", async () => {
  process.env.BCRYPT_WORKERS = "1";
  process.env.MAX_BCRYPT_QUEUE = "2";

  const validHash = await hashPassword("QueueSaturationPass1!", 12);

  // 1 in-flight + 2 queued = 3 accepted, 4th and 5th exceed MAX_BCRYPT_QUEUE=2 immediately.
  const accepted = [
    verifyPassword("QueueSaturationPass1!", validHash),
    verifyPassword("QueueSaturationPass1!", validHash),
    verifyPassword("QueueSaturationPass1!", validHash),
  ];

  let rejectedError: unknown;
  try {
    await verifyPassword("QueueSaturationPass1!", validHash);
  } catch (error) {
    rejectedError = error;
  }

  assert.ok(rejectedError instanceof PasswordPoolOverloadError);
  assert.equal(rejectedError.status, 503);
  assert.equal(rejectedError.code, "SERVICE_BUSY");
  assert.ok(Number.isInteger(rejectedError.retryAfter) && rejectedError.retryAfter >= 1);

  const overloadRes = failure(rejectedError);
  assert.equal(overloadRes.status, 503);
  assert.equal(overloadRes.headers.get("Retry-After"), String(rejectedError.retryAfter));
  assert.deepEqual(await overloadRes.json(), {
    error: rejectedError.message,
    code: "SERVICE_BUSY",
  });

  const authErrRes = failure(
    new AuthError(503, "Service temporarily overloaded.", "SERVICE_BUSY", 7),
  );
  assert.equal(authErrRes.status, 503);
  assert.equal(authErrRes.headers.get("Retry-After"), "7");

  const results = await Promise.all(accepted);
  assert.deepEqual(results, [true, true, true]);
});

test("50 concurrent verifyPassword calls keep main-thread event-loop timer latency under 50ms", async () => {
  process.env.BCRYPT_WORKERS = "4";
  process.env.MAX_BCRYPT_QUEUE = "64";

  const password = "ConcurrentBurstPassword1!";
  const cost12Hash = await hashPassword(password, 12);

  const intervalMs = 10;
  let lastTick = performance.now();
  let maxDelayMs = 0;

  const timer = setInterval(() => {
    const now = performance.now();
    const delay = now - lastTick - intervalMs;
    if (delay > maxDelayMs) {
      maxDelayMs = delay;
    }
    lastTick = now;
  }, intervalMs);

  try {
    const verifications = Array.from({ length: 50 }, (_, index) =>
      verifyPassword(index % 2 === 0 ? password : "WrongPassword123!", cost12Hash),
    );
    const results = await Promise.all(verifications);
    assert.equal(results.length, 50);
    for (let i = 0; i < results.length; i++) {
      assert.equal(results[i], i % 2 === 0);
    }
  } finally {
    clearInterval(timer);
  }

  assert.ok(
    maxDelayMs < 50,
    `Expected main-thread event loop timer delay < 50ms during 50 concurrent bcrypt checks, got ${maxDelayMs.toFixed(2)}ms`,
  );
});
