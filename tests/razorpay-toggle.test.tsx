import { createHmac } from "node:crypto";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getCheckoutProvider,
  InvalidPaymentSignatureError,
  PaymentsUnavailableError,
} from "../backend/payments/providers";
import { settingsSchema } from "../backend/admin/validation";
import { SettingsPanel } from "../frontend/components/admin/settings-panel";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

const razorpayEnv = {
  RAZORPAY_KEY_ID: "rzp_test_U5Ybm11VaiE6fh",
  RAZORPAY_KEY_SECRET: "pp6isSWvaTsdsiB8Hkn227B8",
};

describe("admin payment provider toggle & Razorpay checkout", () => {
  it("selects Razorpay when activeProvider is razorpay and credentials are configured", () => {
    const provider = getCheckoutProvider(razorpayEnv, "user-1", "razorpay");
    expect(provider.name).toBe("razorpay");
  });

  it("fails closed when Razorpay is selected without credentials", () => {
    expect(() => getCheckoutProvider({}, "user-1", "razorpay")).toThrow(PaymentsUnavailableError);
  });

  it("verifies valid Razorpay HMAC-SHA256 signatures and rejects tampered ones", async () => {
    const orderId = "order_Test123";
    const paymentId = "pay_Test456";
    const validSig = createHmac("sha256", razorpayEnv.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: paymentId,
            order_id: orderId,
            amount: 199900,
            currency: "INR",
            status: "captured",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ) as unknown as typeof fetch;

    const { RealPaymentProvider } = await import("../backend/payments/providers");
    const provider = new RealPaymentProvider(razorpayEnv, fetcher);

    const verified = await provider.verifyPayment({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: validSig,
    });
    expect(verified).toMatchObject({
      provider: "razorpay",
      providerOrderId: orderId,
      providerPaymentId: paymentId,
      status: "paid",
    });

    await expect(
      provider.verifyPayment({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: "0".repeat(64),
      }),
    ).rejects.toThrow(InvalidPaymentSignatureError);
  });

  it("validates payment_provider in settingsSchema", () => {
    const base = {
      version: 1,
      gst_enabled: false,
      gst_rate_bps: 1800,
      gstin: "",
      device_limit: 2,
      refund_window_days: 7,
      refund_watch_limit_percent: 20,
      business_name: "IndianXTrade",
      business_address: "Mumbai",
      support_email: "support@example.com",
      public_telegram_url: "",
      public_instagram_url: "",
      private_telegram_url: "",
      private_invite_expires_at: null,
      diwali_theme_enabled: false,
      diwali_theme_starts_at: null,
      diwali_theme_ends_at: null,
    };

    expect(settingsSchema.safeParse({ ...base, payment_provider: "upi" }).success).toBe(true);
    expect(settingsSchema.safeParse({ ...base, payment_provider: "razorpay" }).success).toBe(true);
    expect(settingsSchema.safeParse({ ...base, payment_provider: "cashfree" }).success).toBe(false);
  });

  it("renders Checkout payment method toggle in SettingsPanel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          version: 1,
          gst_enabled: false,
          gst_rate_bps: 1800,
          gstin: "",
          device_limit: 2,
          refund_window_days: 7,
          refund_watch_limit_percent: 10,
          business_name: "",
          business_address: "",
          support_email: "",
          public_telegram_url: "",
          public_instagram_url: "",
          private_telegram_url: "",
          private_invite_expires_at: null,
          diwali_theme_enabled: false,
          diwali_theme_starts_at: null,
          diwali_theme_ends_at: null,
          payment_provider: "upi",
        }),
      })),
    );

    render(<SettingsPanel />);
    expect(await screen.findByRole("heading", { name: "Checkout payment method" })).toBeVisible();
    expect(screen.getByRole("button", { name: "UPI" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Razorpay" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});
