"use strict";

/* eslint-disable @typescript-eslint/no-require-imports */
const { parentPort } = require("node:worker_threads");
const bcrypt = require("bcryptjs");

if (!parentPort) {
  throw new Error("password-worker must run inside a worker thread.");
}

parentPort.on("message", async (message) => {
  const id = message && message.id;
  try {
    if (!message || typeof message !== "object") {
      throw new Error("Invalid password worker payload.");
    }
    if (message.op === "hash") {
      const rounds = Number.isInteger(message.rounds) ? message.rounds : 12;
      const result = await bcrypt.hash(String(message.plain ?? ""), rounds);
      parentPort.postMessage({ id, ok: true, result });
      return;
    }
    if (message.op === "compare") {
      const result = await bcrypt.compare(String(message.plain ?? ""), String(message.hash ?? ""));
      parentPort.postMessage({ id, ok: true, result });
      return;
    }
    throw new Error(`Unsupported password worker operation: ${String(message.op)}`);
  } catch (error) {
    parentPort.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
