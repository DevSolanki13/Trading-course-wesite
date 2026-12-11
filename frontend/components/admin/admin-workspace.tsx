"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BullMark } from "../bull-mark";
import { ThemeToggle } from "../theme-toggle";
import { adminApi, clearAdminApiCache } from "../../lib/admin-api";
import type { AdminCourse } from "../../../shared/admin";

const panelLoaders = {
  courses: () => import("./course-manager"),
  overview: () => import("./overview-panel"),
  students: () => import("./students-panel"),
  orders: () => import("./orders-panel"),
  payments: () => import("./upi-payments-panel"),
  refunds: () => import("./refunds-panel"),
  settings: () => import("./settings-panel"),
  coupons: () => import("./coupons-panel"),
  community: () => import("../community/community-workspace"),
  profile: () => import("./admin-profile-panel"),
  team: () => import("./team-panel"),
  content: () => import("./content-panel"),
  operations: () => import("./operations-panel"),
} as const;

const CourseManager = dynamic(() => panelLoaders.courses().then((module) => module.CourseManager));
const OverviewPanel = dynamic(() => panelLoaders.overview().then((module) => module.OverviewPanel));
const StudentsPanel = dynamic(() => panelLoaders.students().then((module) => module.StudentsPanel));
const OrdersPanel = dynamic(() => panelLoaders.orders().then((module) => module.OrdersPanel));
const UpiPaymentsPanel = dynamic(() =>
  panelLoaders.payments().then((module) => module.UpiPaymentsPanel),
);
const RefundsPanel = dynamic(() => panelLoaders.refunds().then((module) => module.RefundsPanel));
const SettingsPanel = dynamic(() => panelLoaders.settings().then((module) => module.SettingsPanel));
const CouponsPanel = dynamic(() => panelLoaders.coupons().then((module) => module.CouponsPanel));
const CommunityWorkspace = dynamic(() =>
  panelLoaders.community().then((module) => module.CommunityWorkspace),
);
const AdminProfilePanel = dynamic(() =>
  panelLoaders.profile().then((module) => module.AdminProfilePanel),
);
const TeamPanel = dynamic(() => panelLoaders.team().then((module) => module.TeamPanel));
const ContentPanel = dynamic(() => panelLoaders.content().then((module) => module.ContentPanel));
const OperationsPanel = dynamic(() =>
  panelLoaders.operations().then((module) => module.OperationsPanel),
);
import {
  ChartBar,
  Books,
  Users,
  Receipt,
  Bank,
  ArrowUUpLeft,
  Gear,
  CaretDown,
  CaretLeft,
  CaretRight,
  Ticket,
  ClipboardText,
  UserCircle,
  ShieldCheck,
  SignOut,
  ChatsCircle,
  List,
  X,
} from "@phosphor-icons/react";
import { AdminWorkspaceSkeleton } from "./admin-skeletons";

type User = {
  id?: string;
  name?: string;
  email: string;
  phone?: string | null;
  role: "admin" | "support" | "student";
  aal: string;
};
const allViews = [
  { id: "overview", label: "Overview", Icon: ChartBar },
  { id: "courses", label: "Courses", Icon: Books, admin: true },
  { id: "students", label: "Students", Icon: Users },
  { id: "orders", label: "Orders", Icon: Receipt },
  { id: "payments", label: "UPI payments", Icon: Bank, admin: true },
  { id: "refunds", label: "Refunds", Icon: ClipboardText },
  { id: "coupons", label: "Coupons", Icon: Ticket, admin: true },
  { id: "community", label: "Community", Icon: ChatsCircle, admin: true },
  { id: "team", label: "Admins & Team", Icon: ShieldCheck, admin: true },
  { id: "settings", label: "Settings", Icon: Gear, admin: true },
  { id: "profile", label: "Profile & account", Icon: UserCircle },
] as const;
export function AdminWorkspace() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search).get("view");
      if (p && allViews.some((v) => v.id === p)) return p;
    }
    return "courses";
  });
  const [visitedViews, setVisitedViews] = useState<Set<string>>(() => new Set([view]));
  const [error, setError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("indianxtrade_admin_sidebar_collapsed") === "1";
      } catch {
        return false;
      }
    }
    return false;
  });
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("indianxtrade_admin_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // Storage is optional
      }
      return next;
    });
  };
  const drawerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const handleSelectView = (nextView: string) => {
    setView(nextView);
    setVisitedViews((prev) => (prev.has(nextView) ? prev : new Set(prev).add(nextView)));
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("view", nextView);
      window.history.pushState({ view: nextView }, "", url.toString());
    }
  };

  const preloadView = (id: string) => {
    const loader = panelLoaders[id as keyof typeof panelLoaders];
    if (loader) void loader();
  };

  useEffect(() => {
    const onPopState = () => {
      const p = new URLSearchParams(window.location.search).get("view") || "courses";
      if (allViews.some((v) => v.id === p)) {
        setView(p);
        setVisitedViews((prev) => (prev.has(p) ? prev : new Set(prev).add(p)));
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Trap focus, close on Escape, lock body scroll
  useEffect(() => {
    if (!drawerOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (e.key === "Tab" && drawerRef.current) {
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    // Initial focus on first interactive element inside drawer
    const timer = setTimeout(() => {
      const focusables = drawerRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables && focusables.length > 0) {
        focusables[0].focus();
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [drawerOpen]);

  // Restore focus to the menu button only when transitioning from open -> closed
  useEffect(() => {
    if (wasOpenRef.current && !drawerOpen) {
      menuButtonRef.current?.focus();
    }
    wasOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return (
        localStorage.getItem("indianxtrade_admin_avatar") ||
        localStorage.getItem("globalbulls_admin_avatar")
      );
    }
    return null;
  });
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onAvatarUpdate = () => {
      setAvatarUrl(
        localStorage.getItem("indianxtrade_admin_avatar") ||
          localStorage.getItem("globalbulls_admin_avatar"),
      );
    };
    window.addEventListener("indianxtrade_avatar_updated", onAvatarUpdate);
    window.addEventListener("globalbulls_avatar_updated", onAvatarUpdate);
    return () => {
      window.removeEventListener("indianxtrade_avatar_updated", onAvatarUpdate);
      window.removeEventListener("globalbulls_avatar_updated", onAvatarUpdate);
    };
  }, []);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    if (profileMenuOpen) {
      document.addEventListener("mousedown", onDocClick);
      return () => document.removeEventListener("mousedown", onDocClick);
    }
  }, [profileMenuOpen]);

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) {
        setLogoutError("Sign out failed. Please retry.");
        setLoggingOut(false);
        return;
      }
      clearAdminApiCache();
      router.push("/login");
      router.refresh();
    } catch {
      setLogoutError("Sign out failed. Please retry.");
      setLoggingOut(false);
    }
  }
  useEffect(() => {
    let live = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Object.assign(new Error(d.error), { code: d.code, status: r.status });
        return d;
      })
      .then((d) => {
        if (!live) return;
        if (d.user.role === "student") {
          router.replace("/account");
          return;
        }
        if (d.user.aal !== "aal2" && d.user.aal !== "local-demo") {
          router.replace("/admin/login?next=%2Fadmin");
          return;
        }
        if (d.user.role === "support") {
          setView((prev) => {
            const next = prev === "courses" ? "overview" : prev;
            setVisitedViews((visited) =>
              visited.has(next) ? visited : new Set(visited).add(next),
            );
            return next;
          });
        }
        setUser(d.user);
      })
      .catch((e) => {
        if (!live) return;
        if (e.code === "DEVICE_LIMIT") router.replace("/auth/devices?next=%2Fadmin");
        else if (e.status === 401) router.replace("/admin/login?next=%2Fadmin");
        else setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [router]);

  const prevProcessingRef = useRef<Map<string, Map<string, string>>>(new Map());
  useEffect(() => {
    if (!user || user.role === "support") return;
    let active = true;
    let timer: number | null = null;

    async function pollVideoProgress() {
      try {
        const res = await adminApi<{ items?: AdminCourse[] }>("courses?sync=1", undefined, {
          fresh: true,
        });
        if (!active || !Array.isArray(res?.items)) return;

        const nextProcessing = new Map<string, Map<string, string>>();
        let anyProcessing = false;

        for (const c of res.items) {
          const summary = c.videoSummary;
          if (!summary) continue;

          const currentProc = new Map<string, string>();
          for (const item of summary.items) {
            const st = item.status.toLowerCase();
            if (st && st !== "ready" && !st.includes("fail") && st !== "error") {
              currentProc.set(item.lessonId, item.lessonTitle);
              anyProcessing = true;
            }
          }
          if (currentProc.size > 0) {
            nextProcessing.set(c.id, currentProc);
          }

          const prevProc = prevProcessingRef.current.get(c.id);
          if (prevProc && prevProc.size > 0) {
            const finishedTitles: string[] = [];
            for (const [lessonId, lessonTitle] of prevProc.entries()) {
              const nowItem = summary.items.find((x) => x.lessonId === lessonId);
              if (nowItem && nowItem.status.toLowerCase() === "ready") {
                finishedTitles.push(lessonTitle);
              }
            }
            if (finishedTitles.length > 0) {
              if (currentProc.size === 0) {
                toast.success(
                  c.status === "published"
                    ? `All ${summary.total} videos ready — "${c.title}" is now live!`
                    : `All ${summary.total} videos ready in "${c.title}".`,
                );
              } else {
                toast.success(
                  `Video ready: "${finishedTitles[0]}" (${summary.ready}/${summary.total} ready in "${c.title}")`,
                );
              }
            }
          }
        }

        prevProcessingRef.current = nextProcessing;
        if (anyProcessing && active) {
          timer = window.setTimeout(() => {
            void pollVideoProgress();
          }, 9000);
        }
      } catch {
        // Ignore transient background poll errors
      }
    }

    void pollVideoProgress();
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [user, view]);
  if (error)
    return (
      <main id="main-content" className="container admin-page">
        <p role="alert" className="auth-error">
          {error}
        </p>
        <Link className="text-link" href="/admin/login">
          Staff sign-in
        </Link>
      </main>
    );
  if (!user || (user.aal !== "aal2" && user.aal !== "local-demo")) {
    return <AdminWorkspaceSkeleton />;
  }
  const views = allViews.filter((v) => !("admin" in v) || user.role === "admin");
  const workspaceItems = views.filter((item) =>
    ["overview", "courses", "students"].includes(item.id),
  );
  const commerceItems = views.filter((item) =>
    ["orders", "payments", "refunds", "coupons"].includes(item.id),
  );
  const manageItems = views.filter((item) =>
    ["community", "content", "operations", "team", "settings"].includes(item.id),
  );
  const drawerManageItems = views.filter((item) => ["community", "settings"].includes(item.id));
  const renderNavItems = (items: typeof views, onSelect?: () => void) =>
    items.map(({ id, label, Icon }) => (
      <button
        key={id}
        type="button"
        className={view === id ? "is-active" : ""}
        aria-current={view === id ? "page" : undefined}
        title={sidebarCollapsed ? label : undefined}
        onMouseEnter={() => preloadView(id)}
        onFocus={() => preloadView(id)}
        onClick={(e) => {
          handleSelectView(id);
          onSelect?.();
          if (!onSelect) {
            e.currentTarget.focus();
          }
        }}
      >
        <Icon size={18} weight={view === id ? "fill" : "regular"} />
        <span>{label}</span>
      </button>
    ));
  return (
    <main
      id="main-content"
      className={`admin-page ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}
    >
      {/* Mobile drawer backdrop */}
      <div
        className={`admin-drawer-overlay ${drawerOpen ? "is-open" : ""}`}
        aria-hidden={!drawerOpen}
        onClick={() => setDrawerOpen(false)}
      />

      {/* Mobile drawer sheet */}
      <aside
        id="admin-drawer"
        className={`admin-drawer ${drawerOpen ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Admin navigation"
        aria-hidden={!drawerOpen}
        inert={!drawerOpen}
        ref={drawerRef}
      >
        <div className="admin-drawer-header">
          <div
            className="student-workspace-switcher"
            role="status"
            aria-label="Current workspace: Admin"
          >
            <div className="student-workspace-info">
              <ShieldCheck size={17} weight="duotone" color="var(--cobalt, var(--accent))" />
              <span>Staff workspace</span>
            </div>
            <span className="student-workspace-status">
              <i />
              Active
            </span>
          </div>
          <button
            type="button"
            className="admin-drawer-close"
            aria-label="Close navigation menu"
            onClick={() => {
              setDrawerOpen(false);
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="admin-drawer-content">
          <div className="admin-nav-group" aria-label="Workspace navigation">
            <span className="admin-nav-label">Workspace</span>
            {renderNavItems(workspaceItems, () => setDrawerOpen(false))}
          </div>
          <div className="admin-nav-group" aria-label="Commerce navigation">
            <span className="admin-nav-label">Commerce</span>
            {renderNavItems(commerceItems, () => setDrawerOpen(false))}
          </div>
          <div className="admin-nav-group" aria-label="Manage navigation">
            <span className="admin-nav-label">Manage</span>
            {renderNavItems(drawerManageItems, () => setDrawerOpen(false))}
          </div>

          <div className="admin-drawer-account">
            <div className="admin-drawer-user-info">
              <span className="admin-avatar">
                {avatarUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={avatarUrl} alt="Avatar" />
                ) : (
                  (user.name?.trim().charAt(0) || user.email.slice(0, 1)).toUpperCase()
                )}
              </span>
              <div className="admin-drawer-user-details">
                <strong>{user.name || "Admin"}</strong>
                <small>{user.email}</small>
              </div>
            </div>
          </div>
        </div>

        <div className="admin-drawer-footer">
          {logoutError && (
            <p role="alert" className="auth-error admin-logout-error">
              {logoutError}
            </p>
          )}
          <button
            type="button"
            className="admin-signout"
            disabled={loggingOut}
            onClick={() => void logout()}
          >
            <SignOut size={16} />
            <span>{loggingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      </aside>

      {/* Desktop sidebar */}
      <aside className="admin-sidebar" aria-label="Admin sections" inert={drawerOpen}>
        <div className="admin-sidebar-top">
          <Link href="/?preview=1" className="admin-brand" aria-label="indianXtrade storefront">
            <BullMark className="admin-brand-mark" height={30} />
          </Link>
          <button
            type="button"
            className="admin-sidebar-toggle"
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={toggleSidebar}
          >
            {sidebarCollapsed ? <CaretRight size={16} /> : <CaretLeft size={16} />}
          </button>
        </div>
        <div
          className="student-workspace-switcher"
          role="status"
          aria-label="Current workspace: Admin"
        >
          <div className="student-workspace-info">
            <ShieldCheck size={17} weight="duotone" color="var(--cobalt, var(--accent))" />
            <span>Staff workspace</span>
          </div>
          <span className="student-workspace-status">
            <i />
            Active
          </span>
        </div>
        <div className="admin-nav-group" aria-label="Workspace navigation">
          <span className="admin-nav-label">Workspace</span>
          {renderNavItems(workspaceItems)}
        </div>
        <div className="admin-nav-group" aria-label="Commerce navigation">
          <span className="admin-nav-label">Commerce</span>
          {renderNavItems(commerceItems)}
        </div>
        <div className="admin-nav-group" aria-label="Manage navigation">
          <span className="admin-nav-label">Manage</span>
          {renderNavItems(manageItems)}
        </div>
        <div className="admin-sidebar-bottom">
          <Link href="/?preview=1" title={sidebarCollapsed ? "View storefront" : undefined}>
            <ArrowUUpLeft size={18} /> <span>View storefront</span>
          </Link>
          <div className="admin-user-menu-container" ref={profileMenuRef}>
            <button
              type="button"
              className={`admin-user-menu ${profileMenuOpen || view === "profile" ? "is-open" : ""}`}
              onClick={() => setProfileMenuOpen((prev) => !prev)}
              aria-label="Open profile settings menu"
              aria-expanded={profileMenuOpen}
            >
              <span className="admin-avatar">
                {avatarUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={avatarUrl} alt="Avatar" />
                ) : (
                  (user.name?.trim().charAt(0) || user.email.slice(0, 1)).toUpperCase()
                )}
              </span>
              <span>
                <strong>{user.name || "Admin"}</strong>
                <small>{loggingOut ? "Signing out…" : "Edit account"}</small>
              </span>
              <CaretDown
                size={15}
                style={{
                  transform: profileMenuOpen ? "rotate(180deg)" : "none",
                  transition: "transform 0.15s ease",
                }}
              />
            </button>

            {profileMenuOpen && (
              <div className="admin-user-popover" aria-label="Administrator account options">
                <div className="admin-popover-header">
                  <div className="admin-avatar">
                    {avatarUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={avatarUrl} alt="Avatar" />
                    ) : (
                      (user.name?.trim().charAt(0) || user.email.slice(0, 1)).toUpperCase()
                    )}
                  </div>
                  <div className="admin-popover-info">
                    <span className="admin-popover-name">{user.name || "Administrator"}</span>
                    <span className="admin-popover-email">{user.email}</span>
                  </div>
                </div>

                <button
                  type="button"
                  className={`admin-popover-item ${view === "profile" ? "is-active" : ""}`}
                  onClick={() => {
                    handleSelectView("profile");
                    setProfileMenuOpen(false);
                  }}
                >
                  <UserCircle size={16} />
                  <span>Edit profile & credentials</span>
                </button>

                <button
                  type="button"
                  className={`admin-popover-item ${view === "settings" ? "is-active" : ""}`}
                  onClick={() => {
                    handleSelectView("settings");
                    setProfileMenuOpen(false);
                  }}
                >
                  <Gear size={16} />
                  <span>Platform settings</span>
                </button>

                <Link
                  href="/admin/security"
                  className="admin-popover-item"
                  onClick={() => setProfileMenuOpen(false)}
                >
                  <ShieldCheck size={16} />
                  <span>Team security & 2FA</span>
                </Link>

                <div className="admin-popover-divider" />

                {logoutError && (
                  <p role="alert" className="auth-error admin-logout-error">
                    {logoutError}
                  </p>
                )}

                <button
                  type="button"
                  className="admin-popover-item"
                  disabled={loggingOut}
                  onClick={() => void logout()}
                  style={{ color: "#ef4444" }}
                >
                  <SignOut size={16} />
                  <span>{loggingOut ? "Signing out…" : "Sign out"}</span>
                </button>
              </div>
            )}
          </div>
          {logoutError && (
            <p role="alert" className="auth-error admin-logout-error">
              {logoutError}
            </p>
          )}
          <button
            type="button"
            className="admin-signout"
            disabled={loggingOut}
            title={sidebarCollapsed ? "Sign out" : undefined}
            onClick={() => void logout()}
          >
            <SignOut size={16} />
            <span>{loggingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      </aside>
      <div className="admin-content" inert={drawerOpen}>
        <header className="admin-top">
          <div className="admin-top-left">
            <button
              type="button"
              className="admin-menu-toggle"
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              aria-controls="admin-drawer"
              onClick={() => setDrawerOpen(true)}
              ref={menuButtonRef}
            >
              <List size={22} weight="bold" />
            </button>
            <Link
              href="/?preview=1"
              className="admin-brand-mobile"
              aria-label="indianXtrade storefront"
            >
              <BullMark className="admin-brand-mark" height={32} />
            </Link>
            <div className="admin-breadcrumb">
              <span>Admin</span>
              <span>/</span>
              <strong>{views.find((v) => v.id === view)?.label ?? "Workspace"}</strong>
            </div>
          </div>
          <div className="admin-top-actions">
            <ThemeToggle />
          </div>
        </header>
        <div className="admin-main">
          {visitedViews.has("overview") && (
            <div hidden={view !== "overview"} aria-hidden={view !== "overview"}>
              <OverviewPanel onNavigateView={handleSelectView} />
            </div>
          )}
          {visitedViews.has("courses") && user.role === "admin" && (
            <div hidden={view !== "courses"} aria-hidden={view !== "courses"}>
              <CourseManager />
            </div>
          )}
          {visitedViews.has("students") && (
            <div hidden={view !== "students"} aria-hidden={view !== "students"}>
              <StudentsPanel role={user.role as "admin" | "support"} />
            </div>
          )}
          {visitedViews.has("orders") && (
            <div hidden={view !== "orders"} aria-hidden={view !== "orders"}>
              <OrdersPanel role={user.role as "admin" | "support"} />
            </div>
          )}
          {visitedViews.has("payments") && user.role === "admin" && (
            <div hidden={view !== "payments"} aria-hidden={view !== "payments"}>
              <UpiPaymentsPanel />
            </div>
          )}
          {visitedViews.has("refunds") && (
            <div hidden={view !== "refunds"} aria-hidden={view !== "refunds"}>
              <RefundsPanel role={user.role as "admin" | "support"} />
            </div>
          )}
          {visitedViews.has("coupons") && user.role === "admin" && (
            <div hidden={view !== "coupons"} aria-hidden={view !== "coupons"}>
              <CouponsPanel />
            </div>
          )}
          {visitedViews.has("community") && user.role === "admin" && (
            <div hidden={view !== "community"} aria-hidden={view !== "community"}>
              <CommunityWorkspace mode="admin" currentUserId={user.id} />
            </div>
          )}
          {visitedViews.has("content") && user.role === "admin" && (
            <div hidden={view !== "content"} aria-hidden={view !== "content"}>
              <ContentPanel />
            </div>
          )}
          {visitedViews.has("operations") && user.role === "admin" && (
            <div hidden={view !== "operations"} aria-hidden={view !== "operations"}>
              <OperationsPanel view="operations" />
            </div>
          )}
          {visitedViews.has("team") && user.role === "admin" && (
            <div hidden={view !== "team"} aria-hidden={view !== "team"}>
              <TeamPanel currentUserId={user.id} />
            </div>
          )}
          {visitedViews.has("settings") && user.role === "admin" && (
            <div hidden={view !== "settings"} aria-hidden={view !== "settings"}>
              <SettingsPanel />
            </div>
          )}
          {visitedViews.has("profile") && (
            <div hidden={view !== "profile"} aria-hidden={view !== "profile"}>
              <AdminProfilePanel
                user={user}
                onProfileUpdated={(updated) => {
                  setUser((prev) => (prev ? { ...prev, ...updated } : prev));
                }}
              />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
