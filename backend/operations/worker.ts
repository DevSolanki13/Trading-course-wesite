import "server-only";
import { createAdminClient } from "../database/supabase";
import { sendNotification, type Notification } from "../notifications/delivery";
import { operationsEnabled } from "./policy";

export async function runOperations() {
  if (!operationsEnabled()) throw new Error("OPERATIONS_DISABLED");
  const deadline = AbortSignal.timeout(240000);
  const boundedFetch: typeof fetch = (input, init) =>
    fetch(input, {
      ...init,
      signal: AbortSignal.any([deadline, ...(init?.signal ? [init.signal] : [])]),
    });
  const admin = createAdminClient(deadline);
  const summary = { jobs: 0, completed: 0, retried: 0, notifications: 0, accepted: 0, failed: 0 };
  if (process.env.NOTIFICATION_DELIVERY_ENABLED === "true") {
    if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL)
      throw new Error("SENDER_UNCONFIGURED");
    const claimed = await admin.rpc("notification_claim");
    if (claimed.error) throw new Error("NOTIFICATION_CLAIM_FAILED");
    for (const row of (claimed.data ?? []) as (Notification & { user_id: string })[]) {
      summary.notifications++;
      let accepted = false;
      try {
        const user = await admin.auth.admin.getUserById(row.user_id);
        if (!user.error && user.data.user?.email_confirmed_at && user.data.user.email)
          accepted = await sendNotification(row, user.data.user.email, process.env, boundedFetch);
      } catch { }
      const backoff = Math.min(86400, 300 * 2 ** Math.min(row.attempts, 8));
      const saved = await admin
        .from("notification_outbox")
        .update({
          state: accepted ? "sent" : "failed",
          claimed_until: null,
          ...(!accepted
            ? { next_attempt_at: new Date(Date.now() + backoff * 1000).toISOString() }
            : {}),
        })
        .eq("id", row.id)
        .eq("state", "sending")
        .eq("attempts", row.attempts)
        .gt("claimed_until", new Date().toISOString())
        .select("id");
      if (saved.error || saved.data?.length !== 1) summary.failed++;
      if (accepted) summary.accepted++;
      else summary.failed++;
    }
  }
  const metrics = await admin.rpc("commerce_ops_summary");
  if (metrics.error) throw new Error("MONITORING_UNAVAILABLE");
  const alerts = metrics.data as Record<string, number>;
  // Log only aggregate operational signals. No user/order IDs or provider bodies.
  if (Object.values(alerts).some((value) => value > 0))
    console.error("Operations require attention", alerts);
  return {
    ...summary,
    alerts,
    deliveryEnabled: process.env.NOTIFICATION_DELIVERY_ENABLED === "true",
    sandboxEnabled: false,
  };
}
