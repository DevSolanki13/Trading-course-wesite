import { describe, expect, it } from "vitest";
import { settingsSchema } from "../backend/admin/validation";

const baseSettings = {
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
  diwali_theme_enabled: true,
  diwali_theme_starts_at: null,
  diwali_theme_ends_at: null,
};

describe("settingsSchema diwali theme schedule", () => {
  it("accepts valid diwali theme toggle and schedule", () => {
    const result = settingsSchema.safeParse({
      ...baseSettings,
      diwali_theme_enabled: true,
      diwali_theme_starts_at: "2026-11-01T00:00:00.000Z",
      diwali_theme_ends_at: "2026-11-15T00:00:00.000Z",
    });
    expect(result.success).toBe(true);
  });

  it("accepts off state without dates", () => {
    const result = settingsSchema.safeParse({
      ...baseSettings,
      diwali_theme_enabled: false,
      diwali_theme_starts_at: null,
      diwali_theme_ends_at: null,
    });
    expect(result.success).toBe(true);
  });

  it("requires start and end dates when diwali theme is enabled", () => {
    const result = settingsSchema.safeParse({
      ...baseSettings,
      diwali_theme_enabled: true,
      diwali_theme_starts_at: null,
      diwali_theme_ends_at: null,
    });
    expect(result.success).toBe(false);
  });

  it("rejects inverted diwali theme time periods", () => {
    const result = settingsSchema.safeParse({
      ...baseSettings,
      diwali_theme_enabled: true,
      diwali_theme_starts_at: "2026-11-15T00:00:00.000Z",
      diwali_theme_ends_at: "2026-11-01T00:00:00.000Z",
    });
    expect(result.success).toBe(false);
  });
});
