"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { adminApi, operation, formNumber, formText } from "../../lib/admin-api";
import type { SettingsView } from "../../../shared/admin";
import { isDiwaliThemeActive } from "../../../shared/theme";
import { SettingsSkeleton } from "./admin-skeletons";

function toDateTimeLocal(iso: string | null | undefined) {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function SettingsPanel() {
  const router = useRouter();
  const [data, setData] = useState<SettingsView | null>(null);
  const [diwaliEnabled, setDiwaliEnabled] = useState(true);
  const [diwaliStartsAt, setDiwaliStartsAt] = useState("");
  const [diwaliEndsAt, setDiwaliEndsAt] = useState("");
  const [paymentProvider, setPaymentProvider] = useState<"upi" | "razorpay">("upi");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  function syncDiwaliFields(settings: SettingsView) {
    setDiwaliEnabled(settings.diwali_theme_enabled ?? true);
    setDiwaliStartsAt(toDateTimeLocal(settings.diwali_theme_starts_at));
    setDiwaliEndsAt(toDateTimeLocal(settings.diwali_theme_ends_at));
    setPaymentProvider(settings.payment_provider === "razorpay" ? "razorpay" : "upi");
  }

  useEffect(() => {
    adminApi<SettingsView>("settings")
      .then((settings) => {
        setData(settings);
        syncDiwaliFields(settings);
      })
      .catch((e) => setError(e.message));
  }, []);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError("");
    setMessage("");
    if (diwaliEnabled && (!diwaliStartsAt || !diwaliEndsAt)) {
      setError("Set both a start date and an end date when turning on the Diwali theme.");
      setPending(false);
      return;
    }
    if (
      diwaliStartsAt &&
      diwaliEndsAt &&
      new Date(diwaliEndsAt).getTime() <= new Date(diwaliStartsAt).getTime()
    ) {
      setError("Diwali theme end time must be after start time.");
      setPending(false);
      return;
    }
    try {
      await operation("settings", {
        version: data.version,
        gst_enabled: f.get("gst") === "on",
        gst_rate_bps: Math.round(formNumber(f, "gstRate") * 100),
        gstin: formText(f, "gstin").toUpperCase(),
        device_limit: formNumber(f, "deviceLimit"),
        refund_window_days: formNumber(f, "refundDays"),
        refund_watch_limit_percent: formNumber(f, "refundWatch"),
        business_name: formText(f, "businessName"),
        business_address: formText(f, "businessAddress"),
        support_email: formText(f, "supportEmail"),
        public_telegram_url: formText(f, "publicTelegram"),
        public_instagram_url: formText(f, "publicInstagram"),
        private_telegram_url: formText(f, "privateTelegram"),
        private_invite_expires_at: formText(f, "inviteExpiry")
          ? new Date(formText(f, "inviteExpiry")).toISOString()
          : null,
        diwali_theme_enabled: diwaliEnabled,
        diwali_theme_starts_at: diwaliStartsAt ? new Date(diwaliStartsAt).toISOString() : null,
        diwali_theme_ends_at: diwaliEndsAt ? new Date(diwaliEndsAt).toISOString() : null,
        payment_provider: paymentProvider,
      });
      const updated = await adminApi<SettingsView>("settings");
      setData(updated);
      if (typeof updated.diwali_theme_enabled !== "boolean") {
        setError(
          "Diwali theme columns are missing in the VPS PostgreSQL database. Run npm run db:migrate -- --apply (applies backend/database/migrations/202611270032_diwali_theme_settings.sql).",
        );
        return;
      }
      syncDiwaliFields(updated);
      router.refresh();
      setMessage(
        "Settings saved and audited. Changes affect new orders; paid-order snapshots stay unchanged.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Settings could not save.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section>
      <div className="admin-section-head">
        <div>
          <h2>Business settings</h2>
          <p>Set effective tax, access and refund rules before enabling sales.</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="auth-message">
          {message}
        </p>
      )}
      {!data ? (
        <SettingsSkeleton />
      ) : (
        <form className="admin-form admin-settings" key={data.version} onSubmit={save}>
          <div className="admin-panel">
            <h3>Tax and billing</h3>
            <p className="admin-help">
              Only new orders will use these values. Confirm your tax treatment and billing identity
              before sales.
            </p>
            <div className="admin-form-grid">
              <label>
                Business name
                <input name="businessName" maxLength={180} defaultValue={data.business_name} />
              </label>
              <label>
                Support email
                <input name="supportEmail" type="email" defaultValue={data.support_email ?? ""} />
              </label>
            </div>
            <label>
              Business billing address
              <textarea
                name="businessAddress"
                rows={3}
                maxLength={1000}
                defaultValue={data.business_address}
              />
            </label>
            <div className="admin-form-grid">
              <label className="admin-checkbox">
                <input type="checkbox" name="gst" defaultChecked={data.gst_enabled} /> Add GST on
                future orders
              </label>
              <label>
                GST rate (%)
                <input
                  type="number"
                  name="gstRate"
                  min="0"
                  max="100"
                  step="0.01"
                  defaultValue={data.gst_rate_bps / 100}
                />
              </label>
              <label>
                GSTIN, if applicable
                <input name="gstin" maxLength={15} defaultValue={data.gstin ?? ""} />
              </label>
            </div>
          </div>
          <div className="admin-panel">
            <h3>Access and refunds</h3>
            <div className="admin-form-grid">
              <label>
                Active device limit
                <input
                  name="deviceLimit"
                  type="number"
                  min="1"
                  max="2"
                  defaultValue={data.device_limit}
                />
              </label>
              <label>
                Refund window (days)
                <input
                  name="refundDays"
                  type="number"
                  min="0"
                  max="365"
                  defaultValue={data.refund_window_days}
                />
              </label>
              <label>
                Watched-content limit (%)
                <input
                  name="refundWatch"
                  type="number"
                  min="0"
                  max="100"
                  defaultValue={data.refund_watch_limit_percent}
                />
              </label>
            </div>
            <p className="admin-help">
              Reducing the device limit signs out the oldest excess sessions. Refund rule edits
              affect future purchases only.
            </p>
          </div>
          <div className="admin-panel">
            <h3>Official community links</h3>
            <div className="admin-form-grid">
              <label>
                Public Telegram
                <input
                  name="publicTelegram"
                  type="url"
                  defaultValue={data.public_telegram_url ?? ""}
                />
              </label>
              <label>
                Instagram
                <input
                  name="publicInstagram"
                  type="url"
                  defaultValue={data.public_instagram_url ?? ""}
                />
              </label>
              <label>
                Private Telegram invitation
                <input
                  name="privateTelegram"
                  type="url"
                  defaultValue={data.private_telegram_url ?? ""}
                />
              </label>
              <label>
                Private invitation expiry
                <input
                  name="inviteExpiry"
                  type="datetime-local"
                  defaultValue={toDateTimeLocal(data.private_invite_expires_at)}
                />
              </label>
            </div>
            <p className="admin-help">
              Only qualifying buyers see a current invite. The database expiry does not invalidate
              copied Telegram links.
            </p>
          </div>
          <div className="admin-panel">
            <h3>Seasonal theme (Diwali)</h3>
            <p className="admin-help">
              Controls the Diwali header lights, hanging diyas, and greeting video across the entire
              website. Status:{" "}
              <strong>
                {isDiwaliThemeActive({
                  enabled: diwaliEnabled,
                  startsAt: diwaliStartsAt ? new Date(diwaliStartsAt).toISOString() : null,
                  endsAt: diwaliEndsAt ? new Date(diwaliEndsAt).toISOString() : null,
                })
                  ? "Active now"
                  : !diwaliEnabled
                    ? "Off"
                    : "Outside scheduled window"}
              </strong>
              .
            </p>
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`button ${diwaliEnabled ? "button-primary" : "button-secondary"}`}
                aria-pressed={diwaliEnabled}
                onClick={() => setDiwaliEnabled(true)}
              >
                Diwali theme: On
              </button>
              <button
                type="button"
                className={`button ${!diwaliEnabled ? "button-primary" : "button-secondary"}`}
                aria-pressed={!diwaliEnabled}
                onClick={() => setDiwaliEnabled(false)}
              >
                Diwali theme: Off
              </button>
            </div>
            <div className="admin-form-grid">
              <label>
                Start date &amp; time {diwaliEnabled ? "(required)" : "(optional)"}
                <input
                  name="diwaliStartsAt"
                  type="datetime-local"
                  required={diwaliEnabled}
                  value={diwaliStartsAt}
                  onChange={(event) => setDiwaliStartsAt(event.target.value)}
                />
              </label>
              <label>
                End date &amp; time {diwaliEnabled ? "(required)" : "(optional)"}
                <input
                  name="diwaliEndsAt"
                  type="datetime-local"
                  required={diwaliEnabled}
                  value={diwaliEndsAt}
                  onChange={(event) => setDiwaliEndsAt(event.target.value)}
                />
              </label>
            </div>
            <p className="admin-help">
              {diwaliEnabled
                ? "Start and end dates are required while Diwali theme is On and can be edited anytime."
                : "Diwali theme stays Off across the entire website until you turn it On again."}
            </p>
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <button type="submit" className="button button-primary" disabled={pending}>
                {pending ? "Saving..." : "Save Diwali theme"}
              </button>
              {(diwaliStartsAt || diwaliEndsAt) && (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={pending}
                  onClick={() => {
                    setDiwaliStartsAt("");
                    setDiwaliEndsAt("");
                  }}
                >
                  Clear dates
                </button>
              )}
            </div>
            {error && (
              <p role="alert" className="auth-error">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="auth-message">
                {message}
              </p>
            )}
          </div>
          <div className="admin-panel">
            <h3>Checkout payment method</h3>
            <p className="admin-help">
              Choose which payment method is active for new student checkouts. Active:{" "}
              <strong>{paymentProvider === "razorpay" ? "Razorpay" : "UPI"}</strong>.
            </p>
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`button ${paymentProvider === "upi" ? "button-primary" : "button-secondary"}`}
                aria-pressed={paymentProvider === "upi"}
                onClick={() => setPaymentProvider("upi")}
              >
                UPI
              </button>
              <button
                type="button"
                className={`button ${paymentProvider === "razorpay" ? "button-primary" : "button-secondary"}`}
                aria-pressed={paymentProvider === "razorpay"}
                onClick={() => setPaymentProvider("razorpay")}
              >
                Razorpay
              </button>
            </div>
            <p className="admin-help">
              Existing pending orders continue using the method they were created with.
            </p>
          </div>
          <button className="button button-primary" disabled={pending}>
            Save settings
          </button>
        </form>
      )}
    </section>
  );
}
