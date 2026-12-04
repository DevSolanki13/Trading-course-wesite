import "./load-env.mjs";
import pg from "pg";
import { resolveDatabaseTarget, safeDatabaseError } from "./database-target.mjs";

const idIndex = process.argv.indexOf("--user-id");
const emailIndex = process.argv.indexOf("--email");
const rawId = idIndex >= 0 ? (process.argv[idIndex + 1] ?? "").trim() : "";
const rawEmail = emailIndex >= 0 ? (process.argv[emailIndex + 1] ?? "").trim().toLowerCase() : "";
const hasValidId = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(rawId);
const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail);

if ((!hasValidId && !hasValidEmail) || !process.argv.includes("--apply")) {
  console.error(
    "No changes made. Use --user-id <verified UUID> --apply OR --email <verified email> --apply.",
  );
  process.exit(1);
}

const db = new pg.Client(resolveDatabaseTarget());
let connected = false;
try {
  await db.connect();
  connected = true;
  await db.query("begin");
  const userLookup = hasValidId
    ? await db.query("select id, email_confirmed_at from auth.users where id = $1 for update", [
        rawId,
      ])
    : await db.query(
        "select id, email_confirmed_at from auth.users where lower(email) = $1 for update",
        [rawEmail],
      );
  const targetUser = userLookup.rows[0];
  if (!targetUser?.email_confirmed_at) throw new Error("VERIFIED_ACCOUNT_REQUIRED");
  const id = targetUser.id;
  const candidate = await db.query(
    "select role, blocked from public.profiles where id = $1 for update",
    [id],
  );
  if (
    candidate.rows.length !== 1 ||
    candidate.rows[0].role !== "student" ||
    candidate.rows[0].blocked
  )
    throw new Error("STUDENT_PROFILE_REQUIRED");
  await db.query("update public.profiles set role = 'admin' where id = $1 and role = 'student'", [
    id,
  ]);
  await db.query(
    "insert into public.audit_log(actor_id, action, target_type, target_id, details) values(null, 'initial_admin_provisioned', 'account', $1, '{\"operator\":\"vps_cli\"}'::jsonb)",
    [id],
  );
  await db.query("commit");
  console.log(
    "Verified account promoted to Admin; operator audit recorded. Sign in and enroll MFA before using admin tools.",
  );
} catch (error) {
  if (connected) await db.query("rollback").catch(() => {});
  console.error(
    `Admin provisioning failed: ${safeDatabaseError(error)}. No account details shown.`,
  );
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
