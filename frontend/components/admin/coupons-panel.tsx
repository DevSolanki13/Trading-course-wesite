"use client";
import { useEffect, useState } from "react";
import { adminApi, operation, formText, formNumber, money, when } from "../../lib/admin-api";
import type { CouponView } from "../../../shared/admin";
import { CouponsSkeleton } from "./admin-skeletons";

function toDateTimeLocal(iso: string | null | undefined) {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function isCouponExpired(expiresAt: string | null | undefined) {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  return !Number.isNaN(ms) && ms <= Date.now();
}
export function CouponsPanel() {
  const [items, setItems] = useState<CouponView[]>([]);
  const [courses, setCourses] = useState<Array<{ id: string; title: string }>>([]);
  const [editing, setEditing] = useState<CouponView | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  async function load() {
    const d = await adminApi<{ items: CouponView[] }>("coupons");
    setItems(d.items);
  }
  useEffect(() => {
    Promise.all([
      adminApi<{ items: CouponView[] }>("coupons")
        .then((d) => setItems(d.items))
        .catch((e) => setError(e.message)),
      adminApi<{ items: Array<{ id: string; title: string }> }>("courses")
        .then((d) => setCourses(d.items))
        .catch(() => {}),
    ]).finally(() => setLoading(false));
  }, []);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError("");
    setMessage("");
    try {
      await operation("coupon", {
        id: editing?.id,
        version: editing?.version,
        code: formText(f, "code"),
        kind: formText(f, "kind"),
        value:
          formText(f, "kind") === "percent"
            ? Math.round(formNumber(f, "value") * 100)
            : Math.round(formNumber(f, "value") * 100),
        courseId: formText(f, "course") || null,
        expiresAt: formText(f, "expiry") ? new Date(formText(f, "expiry")).toISOString() : null,
        totalLimit: formText(f, "limit") ? formNumber(f, "limit") : null,
        perUserLimit: formNumber(f, "perUser"),
        active: f.get("active") === "on",
      });
      await load();
      setEditing(null);
      setMessage("Coupon saved. Students can use it at checkout.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Coupon could not save.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section>
      <div className="admin-section-head">
        <div>
          <h2>Coupons</h2>
          <p>Generate course-specific or general discounts for students at checkout.</p>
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
      {loading ? (
        <CouponsSkeleton />
      ) : (
        <div className="admin-two-column">
          <form className="admin-panel admin-form" key={editing?.id ?? "new"} onSubmit={save}>
            <h3>{editing ? "Edit coupon" : "Create coupon"}</h3>
            <label>
              Code
              <input
                name="code"
                required
                minLength={3}
                maxLength={32}
                defaultValue={editing?.code}
                placeholder="LEARN10"
              />
            </label>
            <div className="admin-form-grid">
              <label>
                Discount type
                <select name="kind" defaultValue={editing?.kind ?? "percent"}>
                  <option value="percent">Percentage</option>
                  <option value="fixed">Fixed INR</option>
                </select>
              </label>
              <label>
                Amount (percent or INR)
                <input
                  name="value"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  defaultValue={editing ? editing.value / 100 : 10}
                />
              </label>
              <label>
                Applies to course
                <select name="course" defaultValue={editing?.course_id ?? ""}>
                  <option value="">All courses (Site-wide)</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                  {editing?.course_id && !courses.some((c) => c.id === editing.course_id) && (
                    <option value={editing.course_id}>Course: {editing.course_id}</option>
                  )}
                </select>
              </label>
              <label>
                Expires at
                <input
                  name="expiry"
                  type="datetime-local"
                  defaultValue={toDateTimeLocal(editing?.expires_at)}
                />
              </label>
              <label>
                Total uses
                <input
                  name="limit"
                  type="number"
                  min="1"
                  defaultValue={editing?.total_limit ?? ""}
                />
              </label>
              <label>
                Uses per student
                <input
                  name="perUser"
                  type="number"
                  min="1"
                  max="1000"
                  required
                  defaultValue={editing?.per_user_limit ?? 1}
                />
              </label>
            </div>
            <label className="admin-checkbox">
              <input name="active" type="checkbox" defaultChecked={editing?.active ?? true} />{" "}
              Enabled for future checkout
            </label>
            {editing && isCouponExpired(editing.expires_at) && (
              <p className="admin-help">
                This coupon has passed its expiry time. Update Expires at to reactivate it for
                checkout.
              </p>
            )}
            <div className="admin-actions">
              <button className="button button-primary" disabled={pending}>
                Save coupon
              </button>
              {editing && (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
          <div className="admin-panel">
            <h3>Existing codes</h3>
            {items.length ? (
              items.map((c) => {
                const targetCourse = c.course_id
                  ? (courses.find((course) => course.id === c.course_id)?.title ??
                    `Course ${c.course_id.slice(0, 8)}…`)
                  : "Site-wide";
                const isExpired = isCouponExpired(c.expires_at);
                const statusLabel = isExpired ? "Expired" : c.active ? "Enabled" : "Disabled";
                const statusClass = isExpired
                  ? "status-draft"
                  : c.active
                    ? "status-published"
                    : "status-archived";
                return (
                  <div className="admin-list-row" key={c.id}>
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <strong>{c.code}</strong>
                        <span className={`admin-badge ${statusClass}`}>{statusLabel}</span>
                      </div>
                      <span>
                        {c.kind === "fixed" ? money(c.value) : `${(c.value / 100).toFixed(2)}%`} ·{" "}
                        {targetCourse} ·{" "}
                        {c.coupon_redemptions.filter((r) => r.state === "redeemed").length} redeemed
                      </span>
                      <span>
                        {c.expires_at
                          ? `${isExpired ? "Expired" : "Expires"} ${when(c.expires_at)}`
                          : "No expiry"}
                      </span>
                    </div>
                    <button className="text-link" onClick={() => setEditing(c)}>
                      Edit
                    </button>
                  </div>
                );
              })
            ) : (
              <p>No coupons created.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
