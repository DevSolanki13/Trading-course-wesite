export async function activeCheckoutProviderName(): Promise<"upi" | "razorpay"> {
  try {
    const { localDemoEnabled } = await import("../purchase/mode.ts");
    if (localDemoEnabled()) {
      const { localDatabase } = await import("../local/database.ts");
      const db = await localDatabase();
      const row = (
        await db.query<{ payment_provider: string | null }>(
          "select payment_provider from site_settings where id=true",
        )
      ).rows[0];
      return row?.payment_provider === "razorpay" ? "razorpay" : "upi";
    }
    const { createPgAdminClient } = await import("../database/postgres.ts");
    const { data } = await createPgAdminClient()
      .from<{ payment_provider: string | null }>("site_settings")
      .select("payment_provider")
      .eq("id", true)
      .maybeSingle();
    return data?.payment_provider === "razorpay" ? "razorpay" : "upi";
  } catch {
    return "upi";
  }
}
