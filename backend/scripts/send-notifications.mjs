import "./load-env.mjs";
import pg from "pg";
import { resolveDatabaseTarget, safeDatabaseError } from "./database-target.mjs";
import { finishNotification } from "./notification-result.mjs";
import { sendNotification } from "../notifications/delivery.ts";
if (!process.argv.includes("--send")) {
  console.log(
    "No emails sent. Use --send after checking pending refund notifications and the configured sender.",
  );
  process.exit(0);
}
if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
  console.error("No messages claimed: configure RESEND_API_KEY and RESEND_FROM_EMAIL.");
  process.exit(1);
}
const db = new pg.Client(resolveDatabaseTarget());
let processed = 0,
  accepted = 0,
  lostLease = 0;
try {
  await db.connect();
  const rows = (await db.query("select * from public.notification_claim()")).rows;
  for (const row of rows) {
    processed++;
    let success = false;
    try {
      const userResult = await db.query(
        "select email, email_confirmed_at from auth.users where id = $1 limit 1",
        [row.user_id],
      );
      const user = userResult.rows[0];
      if (user?.email_confirmed_at && user.email) {
        success = await sendNotification(row, user.email);
      }
    } catch {}
    if (success) accepted++;
    if (!(await finishNotification(db, row, success))) lostLease++;
  }
  console.log(
    `Processed ${processed} queued messages; ${accepted} accepted by provider, ${processed - accepted} scheduled for retry. Addresses and provider responses withheld.`,
  );
  if (lostLease)
    console.error(
      `${lostLease} results had expired/replaced leases; no newer claim overwritten. Inspect the queue before retrying.`,
    );
  if (accepted !== processed || lostLease) process.exitCode = 1;
} catch (e) {
  console.error(`Notification worker failed: ${safeDatabaseError(e)}. Details withheld.`);
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
