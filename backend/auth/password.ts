import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

const POOL_KEY = Symbol.for("academy.bcrypt-pool");
const DEFAULT_MAX_QUEUE = 64;
const MAX_CONSECUTIVE_SPAWN_FAILURES = 5;

export class PasswordPoolOverloadError extends Error {
  status = 503;
  code = "SERVICE_BUSY";
  retryAfter: number;

  constructor(
    message = "Authentication service is busy. Please try again shortly.",
    retryAfter = 5,
  ) {
    super(message);
    this.name = "PasswordPoolOverloadError";
    this.retryAfter = retryAfter;
  }
}

type WorkerPayload =
  { op: "hash"; plain: string; rounds: number } | { op: "compare"; plain: string; hash: string };

type WorkerMessage = WorkerPayload & { id: number };

type WorkerReply =
  { id: number; ok: true; result: string | boolean } | { id: number; ok: false; error: string };

type PendingJob = {
  id: number;
  payload: WorkerPayload;
  resolve: (value: string | boolean) => void;
  reject: (reason: unknown) => void;
};

type WorkerSlot = {
  index: number;
  worker: Worker;
  busy: boolean;
  dead: boolean;
  completedAny: boolean;
  currentJob: PendingJob | null;
};

type BcryptPoolState = {
  size: number;
  workerPath: string;
  slots: WorkerSlot[];
  queue: PendingJob[];
  nextJobId: number;
  consecutiveSpawnFailures: number;
  shuttingDown: boolean;
};

function parseWorkerCount(): number {
  const defaultCount = Math.min(4, Math.max(2, os.cpus().length - 1));
  const raw = process.env.BCRYPT_WORKERS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return defaultCount;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return defaultCount;
  return Math.min(4, Math.max(1, parsed));
}

function parseMaxQueue(): number {
  const raw = process.env.MAX_BCRYPT_QUEUE?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_MAX_QUEUE;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_MAX_QUEUE;
  return parsed;
}

function resolveWorkerPath(): string {
  const workerFileName = "password-worker.cjs";
  const candidates: string[] = [];

  try {
    if (typeof import.meta.url === "string" && import.meta.url.startsWith("file:")) {
      const moduleDir = path.dirname(fileURLToPath(import.meta.url));
      candidates.push(path.join(moduleDir, workerFileName));
    }
  } catch {
    /* Ignore invalid import.meta.url in bundled runtimes. */
  }

  candidates.push(path.join(process.cwd(), "backend", "auth", workerFileName));

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      /* Try next candidate path. */
    }
  }

  throw new Error("Password worker script (backend/auth/password-worker.cjs) could not be found.");
}

function rejectQueuedJobs(pool: BcryptPoolState, reason: Error): void {
  while (pool.queue.length > 0) {
    const job = pool.queue.shift();
    job?.reject(reason);
  }
}

function dispatchToSlot(pool: BcryptPoolState, slot: WorkerSlot, job: PendingJob): void {
  slot.busy = true;
  slot.currentJob = job;
  slot.worker.ref();
  const message: WorkerMessage = { id: job.id, ...job.payload };
  try {
    slot.worker.postMessage(message);
  } catch (error) {
    slot.busy = false;
    slot.currentJob = null;
    try {
      slot.worker.unref();
    } catch {
      /* Ignore unref errors on torn-down workers. */
    }
    job.reject(error instanceof Error ? error : new Error(String(error)));
    drainQueue(pool);
  }
}

function drainQueue(pool: BcryptPoolState): void {
  if (pool.shuttingDown) return;
  while (pool.queue.length > 0) {
    const idleSlot = pool.slots.find((slot) => !slot.busy && !slot.dead);
    if (!idleSlot) break;
    const nextJob = pool.queue.shift();
    if (!nextJob) break;
    dispatchToSlot(pool, idleSlot, nextJob);
  }
}

function handleWorkerFailure(pool: BcryptPoolState, slot: WorkerSlot, reason: Error): void {
  if (slot.dead) return;
  slot.dead = true;
  slot.busy = false;

  const failedJob = slot.currentJob;
  slot.currentJob = null;
  try {
    slot.worker.unref();
  } catch {
    /* Ignore unref errors on exited workers. */
  }

  if (failedJob) {
    failedJob.reject(reason);
  }

  if (pool.shuttingDown) {
    return;
  }

  if (slot.completedAny) {
    pool.consecutiveSpawnFailures = 0;
  } else {
    pool.consecutiveSpawnFailures += 1;
  }

  if (pool.consecutiveSpawnFailures < MAX_CONSECUTIVE_SPAWN_FAILURES) {
    try {
      const replacement = spawnWorkerSlot(pool, slot.index);
      pool.slots[slot.index] = replacement;
      drainQueue(pool);
      return;
    } catch {
      pool.consecutiveSpawnFailures += 1;
    }
  }

  if (pool.slots.every((entry) => entry.dead)) {
    const holder = globalThis as typeof globalThis & { [POOL_KEY]?: BcryptPoolState };
    if (holder[POOL_KEY] === pool) {
      delete holder[POOL_KEY];
    }
    rejectQueuedJobs(pool, reason);
  }
}

function spawnWorkerSlot(pool: BcryptPoolState, index: number): WorkerSlot {
  const worker = new Worker(pool.workerPath);

  const slot: WorkerSlot = {
    index,
    worker,
    busy: false,
    dead: false,
    completedAny: false,
    currentJob: null,
  };

  worker.on("message", (reply: WorkerReply) => {
    const job = slot.currentJob;
    if (!job || reply?.id !== job.id) {
      return;
    }

    slot.currentJob = null;
    slot.busy = false;
    slot.completedAny = true;
    pool.consecutiveSpawnFailures = 0;
    worker.unref();

    if (reply.ok) {
      job.resolve(reply.result);
    } else {
      job.reject(new Error(reply.error || "Password worker operation failed."));
    }

    drainQueue(pool);
  });

  worker.on("error", (error) => {
    const err = error instanceof Error ? error : new Error(String(error));
    handleWorkerFailure(pool, slot, err);
  });

  worker.on("exit", (code) => {
    handleWorkerFailure(
      pool,
      slot,
      new Error(`Password worker exited unexpectedly with code ${code}.`),
    );
  });

  // Unref after attaching the "message" listener (which internally refs the MessagePort).
  worker.unref();

  return slot;
}

function getPool(): BcryptPoolState {
  const holder = globalThis as typeof globalThis & { [POOL_KEY]?: BcryptPoolState };
  const existing = holder[POOL_KEY];
  if (existing && !existing.shuttingDown) {
    return existing;
  }

  const size = parseWorkerCount();
  const workerPath = resolveWorkerPath();
  const pool: BcryptPoolState = {
    size,
    workerPath,
    slots: [],
    queue: [],
    nextJobId: 1,
    consecutiveSpawnFailures: 0,
    shuttingDown: false,
  };

  holder[POOL_KEY] = pool;
  try {
    for (let i = 0; i < size; i++) {
      pool.slots.push(spawnWorkerSlot(pool, i));
    }
  } catch (error) {
    delete holder[POOL_KEY];
    pool.shuttingDown = true;
    for (const slot of pool.slots) {
      slot.dead = true;
      void slot.worker.terminate().catch(() => {});
    }
    throw error;
  }

  return pool;
}

function enqueueJob(payload: WorkerPayload): Promise<string | boolean> {
  const pool = getPool();

  const idleSlot = pool.slots.find((slot) => !slot.busy && !slot.dead);
  if (!idleSlot) {
    const maxQueue = parseMaxQueue();
    if (pool.queue.length >= maxQueue) {
      const retryAfter = Math.max(1, Math.min(30, Math.ceil((pool.queue.length + 1) / pool.size)));
      return Promise.reject(
        new PasswordPoolOverloadError(
          "Authentication service is busy. Please try again shortly.",
          retryAfter,
        ),
      );
    }
  }

  return new Promise<string | boolean>((resolve, reject) => {
    const job: PendingJob = {
      id: pool.nextJobId++,
      payload,
      resolve,
      reject,
    };
    if (idleSlot) {
      dispatchToSlot(pool, idleSlot, job);
      return;
    }
    pool.queue.push(job);
  });
}

export async function hashPassword(plain: string, rounds = 12): Promise<string> {
  if (typeof plain !== "string") {
    throw new TypeError("Password must be a string.");
  }
  if (!Number.isInteger(rounds) || rounds < 4 || rounds > 31) {
    throw new RangeError("Bcrypt rounds must be an integer between 4 and 31.");
  }
  const result = await enqueueJob({ op: "hash", plain, rounds });
  return String(result);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (typeof plain !== "string" || typeof hash !== "string" || !plain || !hash) {
    return false;
  }
  const result = await enqueueJob({ op: "compare", plain, hash });
  return result === true;
}

export async function shutdownPasswordPool(): Promise<void> {
  const holder = globalThis as typeof globalThis & { [POOL_KEY]?: BcryptPoolState };
  const pool = holder[POOL_KEY];
  if (!pool) return;

  delete holder[POOL_KEY];
  pool.shuttingDown = true;

  const shutdownError = new Error("Password worker pool is shutting down.");
  rejectQueuedJobs(pool, shutdownError);

  await Promise.all(
    pool.slots.map(async (slot) => {
      if (slot.currentJob) {
        const job = slot.currentJob;
        slot.currentJob = null;
        job.reject(shutdownError);
      }
      slot.dead = true;
      slot.busy = false;
      try {
        await slot.worker.terminate();
      } catch {
        /* Ignore termination errors during shutdown. */
      }
    }),
  );
}
