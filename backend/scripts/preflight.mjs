import "./load-env.mjs";
import { existsSync } from "node:fs";
import { readiness } from "../config/environment.ts";
import { upiConfig } from "../payments/upi-config.ts";
import { isSupabaseTarget } from "./database-target.mjs";

const supabaseMode = isSupabaseTarget(process.env);
const checks = readiness(process.env).filter(
  (check) => supabaseMode || check.service !== "supabase",
);
console.log(
  "Service configuration readiness (configuration is not connectivity or launch acceptance)",
);
for (const check of checks) {
  console.log(`${check.configured ? "CONFIGURED" : "MISSING"} ${check.service}`);
  if (check.missing.length) console.log(`  Required keys: ${check.missing.join(", ")}`);
  for (const message of check.invalid) console.log(`  ${message}`);
}
const upi = upiConfig();
console.log(`${upi.configured ? "CONFIGURED" : "MISSING"} UPI collection configuration`);
if (supabaseMode) {
  const linked = existsSync(".vercel/project.json");
  console.log(`Vercel project link: ${linked ? "present (verify target separately)" : "missing"}`);
} else {
  console.log("Deployment mode: standalone VPS PostgreSQL (no Vercel/Supabase link required)");
}
console.log(
  `Public UPI checkout: ${upi.enabled ? "enabled" : "disabled"}; real payment acceptance must be verified separately`,
);
if (checks.some((check) => !check.configured) || !upi.configured) process.exitCode = 1;
