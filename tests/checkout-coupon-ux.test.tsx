import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PurchaseCheckout } from "../frontend/components/purchase-checkout";
import { CouponsPanel } from "../frontend/components/admin/coupons-panel";
import { SettingsPanel } from "../frontend/components/admin/settings-panel";
import { TeamPanel } from "../frontend/components/admin/team-panel";
import { clearAdminApiCache } from "../frontend/lib/admin-api";
import type { PurchaseCourse } from "../shared/purchase";

const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));

const courseFixture: PurchaseCourse = {
  id: "course-fixture",
  slug: "basic-to-advance",
  title: "Basic to Advance",
  description: "Trading education.",
  price: 199900,
  currency: "INR",
  level: "Beginner",
  language: "Hindi",
  thumbnail: null,
  owned: false,
  accessPeriod: 1,
  accessUnit: "months",
  accessExpiresAt: null,
  progress: 0,
  modules: [],
};

beforeEach(() => {
  clearAdminApiCache();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearAdminApiCache();
  push.mockReset();
  refresh.mockReset();
});

it("renders expired coupon message in an accessible alert linked to #ix-coupon for UPI checkout", async () => {
  const request = vi.fn().mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({ error: "This coupon has expired.", code: "COUPON_EXPIRED" }),
  });
  vi.stubGlobal("fetch", request);

  render(<PurchaseCheckout course={courseFixture} provider="upi" tax={0} />);

  const input = screen.getByRole("textbox", { name: "Coupon code" });
  expect(input).toHaveAttribute("id", "ix-coupon");

  fireEvent.change(input, { target: { value: "old10" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("This coupon has expired.");
  expect(input).toHaveAttribute("aria-describedby", alert.id);
  expect(screen.queryByText(/Payment could not be confirmed/i)).toBeNull();
});

it("renders expired coupon message in an accessible alert linked to #ix-coupon for Razorpay/mock checkout", async () => {
  const request = vi.fn().mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({ error: "This coupon has expired.", code: "COUPON_EXPIRED" }),
  });
  vi.stubGlobal("fetch", request);

  render(<PurchaseCheckout course={courseFixture} provider="razorpay" tax={0} />);

  const input = screen.getByRole("textbox", { name: "Coupon code" });
  expect(input).toHaveAttribute("id", "ix-coupon");

  fireEvent.change(input, { target: { value: "old10" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("This coupon has expired.");
  expect(input).toHaveAttribute("aria-describedby", alert.id);
  expect(screen.queryByText(/Payment could not be confirmed/i)).toBeNull();
});

it("clears stale discount on invalid coupon and clears couponError on edit, clear, and submit", async () => {
  vi.useFakeTimers();
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ base: 199900, discount: 50000, total: 149900 }),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ error: "Invalid coupon code.", code: "COUPON_INVALID" }),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ error: "Invalid coupon code.", code: "COUPON_INVALID" }),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ error: "Invalid coupon code.", code: "COUPON_INVALID" }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ order: { id: "order-1", status: "pending" } }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ order: { id: "order-1", status: "paid" } }),
    });
  vi.stubGlobal("fetch", request);

  render(<PurchaseCheckout course={courseFixture} provider="mock" tax={0} />);

  const input = screen.getByRole("textbox", { name: "Coupon code" });
  fireEvent.change(input, { target: { value: "SAVE500" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  });

  expect(screen.getByText("Coupon SAVE500 applied.")).toBeVisible();
  expect(screen.getByText("−₹500.00")).toBeVisible();

  // Re-applying when the server rejects must clear stale applied discount
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  });

  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Invalid coupon code.");
  expect(screen.queryByText("Coupon SAVE500 applied.")).toBeNull();
  expect(screen.queryByText("−₹500.00")).toBeNull();

  // Editing the input clears couponError
  fireEvent.change(input, { target: { value: "BAD1" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input).not.toHaveAttribute("aria-describedby");

  // Re-trigger error, then clear via "I don’t have a coupon"
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Invalid coupon code.");
  fireEvent.click(screen.getByRole("button", { name: /I don.t have a coupon/i }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input).toHaveValue("");

  // Re-trigger error, then submit payment clears couponError
  fireEvent.change(input, { target: { value: "BAD2" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Invalid coupon code.");

  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Pay successfully" }));
  expect(screen.queryByRole("alert")).toBeNull();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
  expect(push).toHaveBeenCalledWith("/checkout/success?orderId=order-1");
});

it("renders Expired badge for active past-expiry coupons and Enabled for valid active coupons", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/api/admin/coupons")) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: "c-expired",
                code: "DIWALI2020",
                kind: "percent",
                value: 2000,
                course_id: null,
                expires_at: "2020-01-01T00:00:00.000Z",
                total_limit: 100,
                per_user_limit: 1,
                active: true,
                version: 1,
                coupon_redemptions: [],
              },
              {
                id: "c-active",
                code: "FUTURE25",
                kind: "fixed",
                value: 25000,
                course_id: null,
                expires_at: "2099-01-01T00:00:00.000Z",
                total_limit: null,
                per_user_limit: 1,
                active: true,
                version: 1,
                coupon_redemptions: [],
              },
              {
                id: "c-disabled",
                code: "PAUSED10",
                kind: "percent",
                value: 1000,
                course_id: null,
                expires_at: null,
                total_limit: null,
                per_user_limit: 1,
                active: false,
                version: 1,
                coupon_redemptions: [],
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ items: [] }),
      };
    }),
  );

  render(<CouponsPanel />);

  expect(await screen.findByText("DIWALI2020")).toBeVisible();
  expect(screen.getByText("Expired")).toBeVisible();
  expect(screen.getByText("FUTURE25")).toBeVisible();
  expect(screen.getByText("Enabled")).toBeVisible();
  expect(screen.getByText("PAUSED10")).toBeVisible();
  expect(screen.getByText("Disabled")).toBeVisible();
});

it("shows VPS PostgreSQL migration copy in SettingsPanel and VPS .env copy in TeamPanel", async () => {
  const baseSettings = {
    version: 1,
    gst_enabled: false,
    gst_rate_bps: 1800,
    gstin: "",
    device_limit: 2,
    refund_window_days: 7,
    refund_watch_limit_percent: 10,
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
    payment_provider: "upi",
  };

  let settingsGets = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/api/admin/settings")) {
        settingsGets += 1;
        return {
          ok: true,
          json: async () =>
            settingsGets === 1
              ? baseSettings
              : { ...baseSettings, diwali_theme_enabled: undefined },
        };
      }
      if (url.includes("/api/admin/operations")) {
        return { ok: true, json: async () => ({ message: "Saved" }) };
      }
      if (url.includes("/api/admin/staff")) {
        return { ok: true, json: async () => ({ staff: [] }) };
      }
      return { ok: true, json: async () => ({}) };
    }),
  );

  const settingsRender = render(<SettingsPanel />);
  await screen.findByRole("button", { name: "Save settings" });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

  await waitFor(() => {
    const alerts = screen.getAllByRole("alert");
    expect(alerts[0]).toHaveTextContent("VPS PostgreSQL");
    expect(alerts[0]).toHaveTextContent("npm run db:migrate -- --apply");
  });
  expect(screen.queryByText(/Supabase SQL Editor/i)).toBeNull();
  settingsRender.unmount();

  render(<TeamPanel />);
  await screen.findByText(/No staff accounts found/i);
  expect(screen.getByText(/VPS/i, { selector: "li" })).toHaveTextContent(".env");
  expect(screen.queryByText(/Vercel/i)).toBeNull();
});
