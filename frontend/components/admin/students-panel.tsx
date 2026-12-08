"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Devices, MagnifyingGlass, X } from "@phosphor-icons/react";
import { adminApi, operation, when, money } from "../../lib/admin-api";
import type { StudentRow, StudentDetail } from "../../../shared/admin";
import { TableSkeleton } from "./admin-skeletons";
type List = { items: StudentRow[]; total: number };
export function StudentsPanel({ role }: { role: "admin" | "support" }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "student" | "admin">("all");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<List | null>(null);
  const [selected, setSelected] = useState<StudentDetail | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  const students = useMemo(() => {
    if (!items?.items) return [];
    const map = new Map<string, StudentRow>();
    for (const s of items.items) {
      const key = (s.email || s.id).toLowerCase().trim();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, s);
      } else {
        const isPlaceholder = (name?: string) =>
          !name ||
          name.trim().toLowerCase() === "test" ||
          name.trim().toLowerCase() === "unnamed learner";
        const preferCurrent = isPlaceholder(existing.full_name) && !isPlaceholder(s.full_name);
        const maxDevices = Math.max(existing.active_devices ?? 0, s.active_devices ?? 0);
        const chosen = preferCurrent ? s : existing;
        map.set(key, {
          ...chosen,
          active_devices: maxDevices,
        });
      }
    }
    const deduped = Array.from(map.values());
    if (roleFilter === "all") return deduped;
    return deduped.filter((s) => s.role === roleFilter);
  }, [items, roleFilter]);

  async function load() {
    const d = await adminApi<List>(`students?q=${encodeURIComponent(search)}&page=${page}`);
    setItems(d);
  }
  useEffect(() => {
    let live = true;
    adminApi<List>(`students?q=${encodeURIComponent(search)}&page=${page}`)
      .then((d) => {
        if (live) setItems(d);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [search, page]);
  async function open(id: string) {
    setError("");
    try {
      setSelected(await adminApi<StudentDetail>(`student?id=${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Student unavailable.");
    }
  }
  async function run(action: string, data: unknown) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await operation(action, data);
      setMessage("Action saved and audited.");
      if (selected) await open(selected.profile.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section>
      <div className="admin-section-head">
        <div>
          <h2>Students</h2>
          <p>Inspect account access, progress and active devices.</p>
        </div>
      </div>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="auth-message" role="status">
          {message}
        </p>
      )}
      <form
        className="admin-search-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setSearch(query.trim());
        }}
      >
        <div className="admin-search-input-wrap">
          <MagnifyingGlass size={16} className="admin-search-icon" aria-hidden="true" />
          <input
            value={query}
            maxLength={120}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or email…"
            aria-label="Search name or email"
          />
          {query && (
            <button
              type="button"
              className="admin-search-clear"
              onClick={() => {
                setQuery("");
                setSearch("");
                setPage(0);
              }}
              aria-label="Clear search query"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <button type="submit" className="button button-secondary admin-search-btn">
          Search
        </button>
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as "all" | "student" | "admin")}
        >
          <option value="all">All roles</option>
          <option value="student">Students</option>
          <option value="admin">Admins</option>
        </select>
        {search && (
          <button
            type="button"
            className="text-link admin-search-reset"
            onClick={() => {
              setQuery("");
              setSearch("");
              setPage(0);
            }}
          >
            Clear filter
          </button>
        )}
      </form>
      {!items ? (
        <TableSkeleton columns={["34%", "32%", "12%", "12%", "10%"]} rows={6} />
      ) : (
        <>
          <div className="admin-table-wrap admin-table-cards">
            <table>
              <caption className="sr-only">Student accounts</caption>
              <colgroup>
                <col style={{ width: "34%" }} />
                <col style={{ width: "32%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "10%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Learner</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th className="admin-col-action">Action</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const isExpanded = selected?.profile.id === s.id;
                  return (
                    <Fragment key={s.id}>
                      <tr className={isExpanded ? "is-expanded" : undefined}>
                        <td data-label="Learner">
                          <div className="student-name-group">
                            <span className="student-name">{s.full_name || "Unnamed learner"}</span>
                            {typeof s.active_devices === "number" && s.active_devices > 0 && (
                              <span
                                className={`device-badge ${s.active_devices >= 2 ? "is-max" : ""}`}
                                title={`${s.active_devices} device${s.active_devices > 1 ? "s" : ""} currently active (limit is 2)`}
                              >
                                <Devices size={13} weight="bold" aria-hidden="true" />
                                <span>
                                  {s.active_devices >= 2
                                    ? "2 devices active"
                                    : `${s.active_devices} device`}
                                </span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="Email" className="admin-break">
                          {s.email}
                        </td>
                        <td data-label="Role">
                          <span className="admin-role-tag">{s.role}</span>
                        </td>
                        <td data-label="Status">
                          <span
                            className={`admin-status-pill ${s.blocked ? "is-danger" : "is-success"}`}
                          >
                            <span className="admin-status-dot" aria-hidden="true" />
                            {s.blocked ? "Blocked" : "Active"}
                          </span>
                        </td>
                        <td data-label="Action" className="admin-col-action">
                          <button
                            className="text-link"
                            onClick={() => (isExpanded ? setSelected(null) : void open(s.id))}
                          >
                            {isExpanded ? "Hide" : "View"}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && selected && (
                        <tr className="admin-student-detail-row">
                          <td colSpan={5}>
                            <section className="admin-panel admin-detail admin-detail-inline">
                              <div className="admin-section-head">
                                <div>
                                  <h3>{selected.profile.full_name || "Learner"}</h3>
                                  <p>
                                    {selected.profile.email} · {selected.profile.role}
                                  </p>
                                </div>
                                <button className="text-link" onClick={() => setSelected(null)}>
                                  Close detail
                                </button>
                              </div>
                              <div className="admin-detail-grid">
                                <div>
                                  <h4>Enrollments</h4>
                                  {selected.enrollments.length ? (
                                    selected.enrollments.map((e) => (
                                      <div className="admin-detail-row" key={e.id}>
                                        <div>
                                          <strong>
                                            {selected.courses.find((c) => c.id === e.course_id)
                                              ?.title || e.course_id}
                                          </strong>
                                          <small>
                                            {e.active ? "Active" : "Revoked"} · {e.source}
                                          </small>
                                        </div>
                                        {role === "admin" && e.active && (
                                          <button
                                            className="text-link"
                                            disabled={pending}
                                            onClick={() =>
                                              run("revoke", {
                                                enrollmentId: e.id,
                                                note: "Access revoked after owner review",
                                              })
                                            }
                                          >
                                            Revoke
                                          </button>
                                        )}
                                      </div>
                                    ))
                                  ) : (
                                    <p className="admin-help">No enrollments yet.</p>
                                  )}
                                  <form
                                    className="admin-form admin-grant-form"
                                    onSubmit={async (e) => {
                                      e.preventDefault();
                                      const form = e.currentTarget;
                                      const f = new FormData(form);
                                      await run("grant", {
                                        userId: selected.profile.id,
                                        courseId: String(f.get("courseId") ?? ""),
                                        note: String(f.get("note") ?? ""),
                                      });
                                      form.reset();
                                    }}
                                  >
                                    <label>
                                      Grant course access
                                      <select name="courseId" required>
                                        {selected.courses.map((c) => (
                                          <option key={c.id} value={c.id}>
                                            {c.title}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    <label>
                                      Reason
                                      <input
                                        name="note"
                                        required
                                        minLength={5}
                                        maxLength={500}
                                        placeholder="Offline purchase, review access, or goodwill"
                                      />
                                    </label>
                                    <button className="button button-secondary" disabled={pending}>
                                      Grant access
                                    </button>
                                  </form>
                                </div>
                                <div>
                                  <h4>Progress and orders</h4>
                                  <p className="admin-help">
                                    {selected.progress.length} lesson records ·{" "}
                                    {selected.devices.length} active devices
                                  </p>
                                  {selected.progress.slice(0, 20).map((p) => (
                                    <div className="admin-detail-row" key={p.lesson_id}>
                                      <span>{p.lesson_id}</span>
                                      <small>
                                        {p.completed ? "Completed" : `${p.watched_seconds}s`}
                                      </small>
                                    </div>
                                  ))}
                                  <h4>Orders</h4>
                                  {selected.orders.length ? (
                                    selected.orders.map((o) => (
                                      <div className="admin-detail-row" key={o.id}>
                                        <span>
                                          {o.status} · {money(o.total_paise)}
                                        </span>
                                        <small>{when(o.created_at)}</small>
                                      </div>
                                    ))
                                  ) : (
                                    <p className="admin-help">No orders yet.</p>
                                  )}
                                  {role === "admin" && selected.profile.role === "student" && (
                                    <div className="admin-actions">
                                      <button
                                        className="button button-secondary"
                                        disabled={pending}
                                        onClick={() =>
                                          run("block", {
                                            userId: selected.profile.id,
                                            blocked: !selected.profile.blocked,
                                            note: selected.profile.blocked
                                              ? "Account restored after review"
                                              : "Account blocked after policy review",
                                          })
                                        }
                                      >
                                        {selected.profile.blocked
                                          ? "Unblock account"
                                          : "Block account"}
                                      </button>
                                      <button
                                        className="text-link"
                                        disabled={pending}
                                        onClick={() =>
                                          run("logout_student", {
                                            userId: selected.profile.id,
                                            note: "Sessions cleared after device review",
                                          })
                                        }
                                      >
                                        Force sign out
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </section>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {!students.length && (
              <div className="admin-empty">
                <h3>No students found</h3>
                <p>
                  {search ? `No accounts match "${search}".` : "No student accounts enrolled yet."}
                </p>
              </div>
            )}
          </div>
          <div className="admin-pagination">
            <span>{items.total} accounts</span>
            <button disabled={page === 0} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button disabled={(page + 1) * 50 >= items.total} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
