"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { PaymentLink } from "./payment-link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Books,
  Compass,
  Receipt,
  UserCircle,
  CaretDown,
  CaretLeft,
  CaretRight,
  PlayCircle,
  Clock,
  GraduationCap,
  ArrowsDownUp,
  ChatsCircle,
  SignOut,
} from "@phosphor-icons/react";
import { BullMark } from "./bull-mark";
import { CourseArtwork } from "./course-artwork";
const PurchasePlayer = dynamic(() =>
  import("./purchase-player").then((module) => module.PurchasePlayer),
);
const CommunityWorkspace = dynamic(() =>
  import("./community/community-workspace").then((module) => module.CommunityWorkspace),
);
import { ThemeToggle } from "./theme-toggle";
import { StudentExplorePanel } from "./student/student-explore-panel";
import { StudentBillingPanel } from "./student/student-billing-panel";
import { StudentProfilePanel } from "./student/student-profile-panel";
import type {
  PurchaseUser,
  PurchaseCourse,
  PurchaseOrder,
  PurchaseLessonContent,
} from "../../shared/purchase";
import { accessExpiryLabel } from "../../shared/course-access";
import { useBillingOrders } from "../lib/use-billing-orders";
import { useHydrated } from "../lib/use-hydrated";

interface StudentDashboardProps {
  user: PurchaseUser;
  courses: PurchaseCourse[];
  allCourses?: PurchaseCourse[];
  orders: PurchaseOrder[];
  initialCommunityUnread?: number;
  initialView?: "courses" | "community" | "explore" | "billing" | "account";
  ordersOnly?: boolean;
  local?: boolean;
  initialCourseSlug?: string;
  initialLessonId?: string;
}

export function StudentDashboard({
  user,
  courses,
  allCourses = [],
  orders: initialOrders,
  initialCommunityUnread = 0,
  initialView = "courses",
  ordersOnly = false,
  local = false,
  initialCourseSlug,
  initialLessonId,
}: StudentDashboardProps) {
  const router = useRouter();
  const interactive = useHydrated();
  const [view, setView] = useState<"courses" | "community" | "explore" | "billing" | "account">(
    ordersOnly ? "billing" : initialView,
  );
  const activateView = (
    targetView: "courses" | "community" | "explore" | "billing" | "account",
  ) => {
    setView(targetView);
  };
  const [courseFilter, setCourseFilter] = useState<"all" | "in_progress" | "completed">("all");
  const [courseSort, setCourseSort] = useState<"newest" | "progress" | "title">("newest");
  const {
    orders,
    syncing: billingSyncing,
    error: billingError,
    refresh: refreshBilling,
  } = useBillingOrders(initialOrders, view === "billing");
  const [exploreQuery, setExploreQuery] = useState("");
  const [exploreLevel, setExploreLevel] = useState("all");
  const [loggingOut, setLoggingOut] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("indianxtrade_student_sidebar_collapsed") === "1";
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
        localStorage.setItem("indianxtrade_student_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // Storage is optional
      }
      return next;
    });
  };

  const [communityUnread, setCommunityUnread] = useState<number>(initialCommunityUnread);

  useEffect(() => {
    if (view === "community") return;
    fetch("/api/community?summary=true", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.unreadCount === "number") {
          setCommunityUnread(data.unreadCount);
        }
      })
      .catch(() => {});
  }, [view]);

  // Active playing course state (when video player is open in the main area)
  const [activeCourseSlug, setActiveCourseSlug] = useState<string | null>(
    initialCourseSlug || null,
  );
  const [activeLessonId, setActiveLessonId] = useState<string | null>(initialLessonId || null);
  const [activeLessonContent, setActiveLessonContent] = useState<PurchaseLessonContent | null>(
    null,
  );
  const [lessonState, setLessonState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [lessonErrorMessage, setLessonErrorMessage] = useState<string | null>(null);
  const [lessonFetchTrigger, setLessonFetchTrigger] = useState(0);

  const handleSelectView = (
    targetView: "courses" | "community" | "explore" | "billing" | "account",
    event?: React.MouseEvent<HTMLButtonElement>,
  ) => {
    activateView(targetView);
    setActiveCourseSlug(null);
    setActiveLessonId(null);
    setActiveLessonContent(null);
    setLessonState("idle");
    setLessonErrorMessage(null);
    if (typeof window !== "undefined") {
      const url = targetView === "courses" ? "/dashboard" : `/dashboard?view=${targetView}`;
      window.history.pushState(null, "", url);
      window.scrollTo?.({ top: 0, behavior: "auto" });
    }
    event?.currentTarget.focus();
  };

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      const urlView = params.get("view") || params.get("tab");
      const urlCourse = params.get("course");
      const urlLesson = params.get("lesson");
      if (
        urlView === "explore" ||
        urlView === "billing" ||
        urlView === "account" ||
        urlView === "courses"
      ) {
        activateView(urlView);
      } else if (!urlCourse) {
        activateView("courses");
      }
      if (urlCourse) {
        setActiveCourseSlug(urlCourse);
        setActiveLessonId(urlLesson || null);
      } else {
        setActiveCourseSlug(null);
        setActiveLessonId(null);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const [activeCourseOrigin, setActiveCourseOrigin] = useState<"courses" | "explore">("courses");
  const [lastExploreSlug, setLastExploreSlug] = useState<string | null>(initialCourseSlug || null);

  const handleOpenCourse = (slug: string, lessonId?: string | null) => {
    setActiveCourseOrigin(view === "explore" ? "explore" : "courses");
    if (view === "explore") {
      setLastExploreSlug(slug);
    }
    activateView("courses");
    setActiveCourseSlug(slug);
    setActiveLessonId(lessonId || null);
    setActiveLessonContent(null);
    setLessonState("loading");
    setLessonErrorMessage(null);
    if (typeof window !== "undefined") {
      const url = lessonId
        ? `/dashboard?course=${encodeURIComponent(slug)}&lesson=${encodeURIComponent(lessonId)}`
        : `/dashboard?course=${encodeURIComponent(slug)}`;
      window.history.pushState(null, "", url);
    }
  };

  const handleCloseCourse = () => {
    const origin = activeCourseOrigin;
    setActiveCourseSlug(null);
    setActiveLessonId(null);
    setActiveLessonContent(null);
    setLessonState("idle");
    setLessonErrorMessage(null);
    if (origin === "explore") {
      activateView("explore");
      if (typeof window !== "undefined") {
        window.history.pushState(null, "", "/dashboard?view=explore");
      }
    } else {
      activateView("courses");
      if (typeof window !== "undefined") {
        window.history.pushState(null, "", "/dashboard");
      }
    }
  };

  const handleLessonChange = (lessonId: string) => {
    setActiveLessonId(lessonId);
    setActiveLessonContent(null);
    setLessonState("loading");
    setLessonErrorMessage(null);
    if (typeof window !== "undefined" && activeCourseSlug) {
      window.history.replaceState(
        null,
        "",
        `/dashboard?course=${encodeURIComponent(activeCourseSlug)}&lesson=${encodeURIComponent(lessonId)}`,
      );
    }
  };

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const r = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw new Error("Sign out failed. Please retry.");
      router.push("/login");
      router.refresh();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Sign out failed. Please retry.");
      setLoggingOut(false);
    }
  }

  // Enrolled courses list
  const enrolledCourses = useMemo(() => {
    return courses.length > 0 ? courses : allCourses.filter((c) => c.owned || c.accessExpiresAt);
  }, [courses, allCourses]);

  // Catalog for exploration (all courses)
  const catalogueList = useMemo(() => {
    return allCourses.length > 0 ? allCourses : enrolledCourses;
  }, [allCourses, enrolledCourses]);

  // Overall Statistics
  const stats = useMemo(() => {
    const totalEnrolled = enrolledCourses.length;
    let totalCompletedLessons = 0;
    let totalLessons = 0;
    let progressSum = 0;

    enrolledCourses.forEach((c) => {
      progressSum += c.progress;
      const allLessons = c.modules.flatMap((m) => m.lessons);
      totalLessons += allLessons.length;
      totalCompletedLessons += allLessons.filter((l) => l.completed).length;
    });

    const avgProgress = totalEnrolled > 0 ? Math.round(progressSum / totalEnrolled) : 0;
    const activeAccessCount = enrolledCourses.filter((c) => c.owned).length;

    return {
      totalEnrolled,
      avgProgress,
      totalCompletedLessons,
      totalLessons,
      activeAccessCount,
    };
  }, [enrolledCourses]);

  // Currently active or featured course to continue
  const featuredCourse = useMemo(() => {
    if (!enrolledCourses.length) return null;
    return enrolledCourses.find((c) => c.progress < 100) || enrolledCourses[0];
  }, [enrolledCourses]);

  const featuredNextLesson = useMemo(() => {
    if (!featuredCourse) return null;
    const lessons = featuredCourse.modules.flatMap((m) => m.lessons);
    return lessons.find((l) => !l.completed) || lessons[0];
  }, [featuredCourse]);

  const inProgressCount = useMemo(
    () => enrolledCourses.filter((c) => c.progress > 0 && c.progress < 100).length,
    [enrolledCourses],
  );
  const completedCount = useMemo(
    () => enrolledCourses.filter((c) => c.progress === 100).length,
    [enrolledCourses],
  );

  // Filtered and sorted enrolled courses
  const filteredCourses = useMemo(() => {
    const list = enrolledCourses.filter((course) => {
      if (courseFilter === "in_progress") return course.progress > 0 && course.progress < 100;
      if (courseFilter === "completed") return course.progress === 100;
      return true;
    });
    if (courseSort === "progress") {
      return [...list].sort((a, b) => b.progress - a.progress);
    }
    if (courseSort === "title") {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [enrolledCourses, courseFilter, courseSort]);

  // Available levels derived dynamically from published courses
  const availableLevels = useMemo(() => {
    const set = new Set<string>();
    for (const c of catalogueList) {
      if (c.level) set.add(c.level.trim());
    }
    return Array.from(set);
  }, [catalogueList]);

  // Filtered catalogue courses for explore tab
  const filteredExploreCourses = useMemo(() => {
    return catalogueList.filter((c) => {
      const matchQuery =
        !exploreQuery.trim() ||
        c.title.toLowerCase().includes(exploreQuery.toLowerCase()) ||
        c.description.toLowerCase().includes(exploreQuery.toLowerCase()) ||
        c.slug.toLowerCase().includes(exploreQuery.toLowerCase());
      const matchLevel =
        exploreLevel === "all" || c.level.toLowerCase() === exploreLevel.toLowerCase();
      return matchQuery && matchLevel;
    });
  }, [catalogueList, exploreQuery, exploreLevel]);

  // Computed active course when user is watching a course in the main area
  const activeCourse = useMemo(() => {
    if (!activeCourseSlug) return null;
    return (
      courses.find((c) => c.slug === activeCourseSlug) ||
      allCourses.find((c) => c.slug === activeCourseSlug) ||
      null
    );
  }, [courses, allCourses, activeCourseSlug]);

  const activeLessonSummary = useMemo(() => {
    if (!activeCourse) return null;
    const lessons = activeCourse.modules.flatMap((m) => m.lessons);
    if (activeLessonId) {
      return lessons.find((l) => l.id === activeLessonId) || lessons[0];
    }
    return lessons.find((l) => !l.completed) || lessons[0];
  }, [activeCourse, activeLessonId]);

  const currentActiveLessonId = activeLessonSummary?.id;

  useEffect(() => {
    if (!currentActiveLessonId) {
      return;
    }
    let cancelled = false;
    const controller = new AbortController();

    fetch(`/api/purchase/lesson?id=${encodeURIComponent(currentActiveLessonId)}`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) {
          const errData = await r.json().catch(() => ({}));
          throw new Error(errData?.error || `Unable to load lesson (HTTP ${r.status})`);
        }
        return r.json();
      })
      .then((data) => {
        if (!cancelled) {
          if (data.lesson) {
            setActiveLessonContent(data.lesson);
            setLessonState("ready");
          } else {
            setLessonState("error");
            setLessonErrorMessage("Lesson content could not be found.");
          }
        }
      })
      .catch((err) => {
        if (!cancelled && err.name !== "AbortError") {
          setLessonState("error");
          setLessonErrorMessage(
            err instanceof Error ? err.message : "Failed to load lesson content.",
          );
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentActiveLessonId, lessonFetchTrigger]);

  return (
    <main
      id="main-content"
      className={`admin-page student-dashboard-page ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}
      inert={!interactive}
    >
      {/* =========================================================================
          LEFT SIDEBAR (Identical to Admin Workspace)
          ========================================================================= */}
      <aside className="admin-sidebar" aria-label="Student dashboard navigation">
        <div className="admin-sidebar-top">
          <Link href="/" className="admin-brand" aria-label="indianXtrade storefront">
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

        {/* Workspace pill */}
        <div
          className="student-workspace-switcher"
          role="status"
          aria-label="Current workspace: Student"
        >
          <div className="student-workspace-info">
            <GraduationCap size={17} weight="duotone" color="var(--cobalt, var(--accent))" />
            <span>Student workspace</span>
          </div>
          <span className="student-workspace-status">
            <i />
            Active
          </span>
        </div>

        {/* Navigation Group: STUDY */}
        <div className="admin-nav-group" role="tablist" aria-label="Study navigation">
          <span className="admin-nav-label">Study</span>
          <button
            type="button"
            role="tab"
            aria-selected={view === "courses"}
            className={view === "courses" ? "is-active" : ""}
            title={sidebarCollapsed ? "My courses" : undefined}
            onClick={(e) => handleSelectView("courses", e)}
            aria-current={view === "courses" ? "page" : undefined}
          >
            <Books size={18} weight={view === "courses" ? "fill" : "regular"} />
            <span>My courses</span>
            {enrolledCourses.length > 0 && (
              <span className="student-nav-badge">({enrolledCourses.length})</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "community"}
            className={view === "community" ? "is-active" : ""}
            title={sidebarCollapsed ? "Community" : undefined}
            onClick={(e) => handleSelectView("community", e)}
            aria-current={view === "community" ? "page" : undefined}
          >
            <ChatsCircle size={18} weight={view === "community" ? "fill" : "regular"} />
            <span>Community</span>
            {communityUnread > 0 && (
              <span
                className="student-nav-badge"
                style={{ fontVariantNumeric: "tabular-nums" }}
                aria-label={`${communityUnread} unread posts`}
              >
                {communityUnread}
              </span>
            )}
          </button>
        </div>

        {/* Navigation Group: DISCOVER */}
        <div className="admin-nav-group" role="tablist" aria-label="Discover navigation">
          <span className="admin-nav-label">Discover</span>
          <button
            type="button"
            role="tab"
            aria-selected={view === "explore"}
            className={view === "explore" ? "is-active" : ""}
            title={sidebarCollapsed ? "Explore courses" : undefined}
            onClick={(e) => handleSelectView("explore", e)}
            aria-current={view === "explore" ? "page" : undefined}
          >
            <Compass size={18} weight={view === "explore" ? "fill" : "regular"} />
            <span>Explore courses</span>
          </button>
        </div>

        {/* Navigation Group: ACCOUNT */}
        <div className="admin-nav-group" role="tablist" aria-label="Account navigation">
          <span className="admin-nav-label">Account</span>
          <button
            type="button"
            role="tab"
            aria-selected={view === "billing"}
            className={view === "billing" ? "is-active" : ""}
            title={sidebarCollapsed ? "Billing & receipts" : undefined}
            onClick={(e) => handleSelectView("billing", e)}
            aria-current={view === "billing" ? "page" : undefined}
          >
            <Receipt size={18} weight={view === "billing" ? "fill" : "regular"} />
            <span>Billing & receipts</span>
            {orders.length > 0 && <span className="student-nav-badge">({orders.length})</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "account"}
            className={view === "account" ? "is-active" : ""}
            title={sidebarCollapsed ? "Profile & settings" : undefined}
            onClick={(e) => handleSelectView("account", e)}
            aria-current={view === "account" ? "page" : undefined}
          >
            <UserCircle size={18} weight={view === "account" ? "fill" : "regular"} />
            <span>Profile & settings</span>
          </button>
        </div>

        {/* Sidebar Bottom: User Menu */}
        <div className="admin-sidebar-bottom">
          <button
            type="button"
            className="admin-user-menu"
            title={sidebarCollapsed ? user.name || "Profile & settings" : undefined}
            onClick={(e) => handleSelectView("account", e)}
            aria-label="Open profile settings"
          >
            <span className="admin-avatar">
              {(user.name || user.email).slice(0, 1).toUpperCase()}
            </span>
            <span>
              <strong>{user.name || "Student"}</strong>
              <small>{user.email}</small>
            </span>
            <CaretDown size={15} />
          </button>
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

      {/* =========================================================================
          RIGHT CONTENT AREA
          ========================================================================= */}
      <div className="admin-content">
        {/* Top Header / Breadcrumb Bar */}
        <header className="student-top-bar">
          <div className="student-breadcrumb">
            <button
              type="button"
              className="student-breadcrumb-link"
              onClick={() => handleSelectView("courses")}
            >
              Student
            </button>
            <span style={{ color: "var(--line)" }}>/</span>
            <span className="student-breadcrumb-current">
              {view === "courses" &&
                (activeCourse ? (
                  <>
                    <button
                      type="button"
                      className="student-breadcrumb-link"
                      onClick={handleCloseCourse}
                      style={{ display: "inline" }}
                    >
                      My courses
                    </button>
                    <span style={{ color: "var(--line)", margin: "0 8px" }}>/</span>
                    <span>{activeCourse.title}</span>
                  </>
                ) : (
                  "My courses"
                ))}
              {view === "community" && "Community"}
              {view === "explore" && "Explore courses"}
              {view === "billing" && "Billing & receipts"}
              {view === "account" && "Profile & settings"}
            </span>
          </div>

          <div className="student-top-actions">
            <ThemeToggle />
            {local && <span className="student-demo-badge">Local demo</span>}
          </div>
        </header>

        {/* Inner Content Area */}
        <div className="student-main-content">
          {/* =====================================================================
              VIEW: MY COURSES (Combined Overview + Courses)
              ===================================================================== */}
          {view === "courses" && (
            <div key="courses" className="student-tab-panel-enter">
              {activeCourse ? (
                activeLessonContent ? (
                  <div className="student-active-player-wrap">
                    <PurchasePlayer
                      key={activeLessonContent.id}
                      course={activeCourse}
                      lesson={activeLessonContent}
                      user={user}
                      onBack={handleCloseCourse}
                      onLessonChange={handleLessonChange}
                    />
                  </div>
                ) : lessonState === "error" ? (
                  <div className="student-active-player-wrap" style={{ padding: "40px 24px" }}>
                    <div
                      style={{
                        maxWidth: "520px",
                        margin: "60px auto",
                        textAlign: "center",
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderRadius: "12px",
                        padding: "32px 24px",
                      }}
                      role="alert"
                    >
                      <h3
                        style={{
                          fontSize: "18px",
                          color: "var(--danger)",
                          margin: "0 0 8px",
                        }}
                      >
                        We couldn&apos;t load this lesson
                      </h3>
                      <p style={{ color: "var(--muted)", fontSize: "14px", margin: "0 0 20px" }}>
                        {lessonErrorMessage ||
                          "An unexpected error occurred while loading this lesson. Please check your connection or retry."}
                      </p>
                      <div
                        style={{
                          display: "flex",
                          gap: "12px",
                          justifyContent: "center",
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          className="button button-primary button-sm"
                          onClick={() => {
                            setLessonState("loading");
                            setLessonErrorMessage(null);
                            setLessonFetchTrigger((v) => v + 1);
                          }}
                        >
                          Retry loading
                        </button>
                        <button
                          type="button"
                          className="button button-secondary button-sm"
                          onClick={handleCloseCourse}
                        >
                          Back to courses
                        </button>
                        <Link
                          href="/contact?topic=learning"
                          className="button button-secondary button-sm"
                        >
                          Contact support
                        </Link>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="student-active-player-wrap"
                    style={{ padding: "40px 24px", textAlign: "center" }}
                  >
                    <div style={{ maxWidth: "480px", margin: "60px auto" }}>
                      <div className="admin-loading-spinner" style={{ margin: "0 auto 16px" }} />
                      <h3 style={{ fontSize: "18px", margin: "0 0 8px" }}>Loading classroom…</h3>
                      <p style={{ color: "var(--muted)", fontSize: "14px", margin: 0 }}>
                        Preparing lesson materials and authorized stream.
                      </p>
                    </div>
                  </div>
                )
              ) : (
                <div className="student-dashboard-stage">
                  <div className="student-main-stage">
                    <div className="student-page-title-row">
                      <h1>My Dashboard</h1>
                    </div>

                    {/* Top Bento Row: Metrics Summary + Active/Upgrade Spotlight */}
                    <div className="student-bento-row">
                      <section className="student-overview-card" aria-label="Learning metrics">
                        <div className="student-overview-head">
                          <h2>Learning overview</h2>
                          <p>Track your active modules and pick up where you left off</p>
                        </div>

                        <div className="student-overview-body">
                          <div className="student-metric-tiles">
                            <div className="student-metric-tile">
                              <strong>{inProgressCount}</strong>
                              <span>In Progress</span>
                            </div>
                            <div className="student-metric-tile">
                              <strong>{completedCount}</strong>
                              <span>Completed</span>
                            </div>
                            <div className="student-metric-tile">
                              <strong>
                                {stats.totalCompletedLessons}/{stats.totalLessons}
                              </strong>
                              <span>Lessons Done</span>
                            </div>
                          </div>

                          <div className="student-quickstart-box">
                            <p>
                              {featuredCourse
                                ? `Next up: ${featuredNextLesson?.title || featuredCourse.title}`
                                : "Not sure where to start? Explore our structured trading tracks"}
                            </p>
                            {featuredCourse && featuredCourse.owned ? (
                              <button
                                type="button"
                                className="student-quickstart-link"
                                onClick={() =>
                                  handleOpenCourse(
                                    featuredCourse.slug,
                                    featuredNextLesson?.id || null,
                                  )
                                }
                              >
                                <span>Resume lesson</span>
                                <PlayCircle size={15} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="student-quickstart-link"
                                onClick={() => handleSelectView("explore")}
                              >
                                <span>Explore catalogue</span>
                                <Compass size={15} />
                              </button>
                            )}
                          </div>
                        </div>
                      </section>

                      {featuredCourse && (
                        <aside className="student-spotlight-card" aria-label="Featured program">
                          <h3>{featuredCourse.title}</h3>
                          <p>
                            {featuredCourse.owned ? "Active program:" : "Renewal required:"}{" "}
                            {featuredCourse.progress}% completed,{" "}
                            {featuredCourse.accessExpiresAt
                              ? accessExpiryLabel(featuredCourse.accessExpiresAt)
                              : "Unlimited access"}
                          </p>
                          <div className="student-progress-bar">
                            <div
                              className="student-progress-fill"
                              style={{ width: `${featuredCourse.progress}%` }}
                            />
                          </div>
                          <div className="student-spotlight-actions">
                            {featuredCourse.owned ? (
                              <button
                                type="button"
                                className="button button-primary button-sm"
                                onClick={() =>
                                  handleOpenCourse(
                                    featuredCourse.slug,
                                    featuredNextLesson?.id || null,
                                  )
                                }
                              >
                                <PlayCircle size={16} />
                                <span>
                                  {featuredCourse.progress === 100
                                    ? "Review course"
                                    : featuredCourse.progress > 0
                                      ? "Resume lesson"
                                      : "Start course"}
                                </span>
                              </button>
                            ) : (
                              <PaymentLink
                                className="button button-primary button-sm"
                                href={`/checkout/${featuredCourse.slug}`}
                              >
                                Renew access
                              </PaymentLink>
                            )}
                          </div>
                        </aside>
                      )}
                    </div>

                    {/* Underline Tabs & Sort Toolbar */}
                    <div className="student-section-block">
                      <div className="student-tabs-toolbar">
                        <div className="student-underline-tabs" role="tablist">
                          <button
                            type="button"
                            role="tab"
                            aria-selected={courseFilter === "all"}
                            className={`student-underline-tab ${courseFilter === "all" ? "is-active" : ""}`}
                            onClick={() => setCourseFilter("all")}
                          >
                            All Courses ({enrolledCourses.length})
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={courseFilter === "in_progress"}
                            className={`student-underline-tab ${
                              courseFilter === "in_progress" ? "is-active" : ""
                            }`}
                            onClick={() => setCourseFilter("in_progress")}
                          >
                            In Progress ({inProgressCount})
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={courseFilter === "completed"}
                            className={`student-underline-tab ${courseFilter === "completed" ? "is-active" : ""}`}
                            onClick={() => setCourseFilter("completed")}
                          >
                            Completed ({completedCount})
                          </button>
                        </div>

                        <label className="student-sort-wrap">
                          <ArrowsDownUp
                            size={15}
                            className="student-sort-icon"
                            aria-hidden="true"
                          />
                          <span className="sr-only">Sort enrolled courses</span>
                          <select
                            className="student-sort-select"
                            value={courseSort}
                            onChange={(e) =>
                              setCourseSort(e.target.value as "newest" | "progress" | "title")
                            }
                            aria-label="Sort enrolled courses"
                          >
                            <option value="newest">Newest</option>
                            <option value="progress">Highest Progress</option>
                            <option value="title">Title (A–Z)</option>
                          </select>
                        </label>
                      </div>

                      {filteredCourses.length ? (
                        <div
                          key={courseFilter}
                          className="student-course-grid student-tab-panel-enter"
                        >
                          {filteredCourses.map((course) => {
                            const allLessons = course.modules.flatMap((m) => m.lessons);
                            const completedLessons = allLessons.filter((l) => l.completed).length;
                            const next = allLessons.find((l) => !l.completed) || allLessons[0];
                            const isExpired = !course.owned;

                            return (
                              <article className="student-course-card" key={course.id}>
                                <div className="student-course-card-thumb">
                                  {isExpired ? (
                                    course.thumbnail ? (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img src={course.thumbnail} alt={course.title} />
                                    ) : (
                                      <CourseArtwork
                                        kind={
                                          course.slug.includes("price")
                                            ? "structure"
                                            : course.slug.includes("risk")
                                              ? "risk"
                                              : "foundations"
                                        }
                                      />
                                    )
                                  ) : (
                                    <button
                                      type="button"
                                      className="student-course-thumb-trigger"
                                      onClick={() =>
                                        handleOpenCourse(course.slug, next?.id || null)
                                      }
                                      aria-label={`Open ${course.title}`}
                                    >
                                      {course.thumbnail ? (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img src={course.thumbnail} alt={course.title} />
                                      ) : (
                                        <CourseArtwork
                                          kind={
                                            course.slug.includes("price")
                                              ? "structure"
                                              : course.slug.includes("risk")
                                                ? "risk"
                                                : "foundations"
                                          }
                                        />
                                      )}
                                    </button>
                                  )}
                                  <span
                                    className={`student-course-status-badge ${
                                      isExpired ? "status-expired" : "status-active"
                                    }`}
                                  >
                                    {isExpired ? "Access expired" : "Active access"}
                                  </span>
                                </div>

                                <div className="student-course-card-body">
                                  <h4>
                                    {isExpired ? (
                                      course.title
                                    ) : (
                                      <button
                                        type="button"
                                        className="student-course-title-trigger"
                                        onClick={() =>
                                          handleOpenCourse(course.slug, next?.id || null)
                                        }
                                      >
                                        {course.title}
                                      </button>
                                    )}
                                  </h4>
                                  <div className="student-course-meta-row">
                                    <span>
                                      <Clock size={14} />
                                      {course.accessExpiresAt
                                        ? accessExpiryLabel(course.accessExpiresAt)
                                        : "Unlimited"}
                                    </span>
                                    <span>
                                      {completedLessons} / {allLessons.length} lessons
                                    </span>
                                  </div>

                                  {!isExpired && next && course.progress < 100 && (
                                    <div className="student-course-next-lesson">
                                      <PlayCircle size={14} weight="fill" aria-hidden="true" />
                                      <span>Next: {next.title}</span>
                                    </div>
                                  )}

                                  <div className="student-course-progress-wrap">
                                    <div className="student-course-progress-label">
                                      <span>Overall completion</span>
                                      <strong>{course.progress}%</strong>
                                    </div>
                                    <div className="student-progress-bar">
                                      <div
                                        className="student-progress-fill"
                                        style={{ width: `${course.progress}%` }}
                                      />
                                    </div>
                                  </div>

                                  <div className="student-course-card-footer">
                                    {isExpired ? (
                                      <PaymentLink
                                        className="button button-primary button-sm"
                                        style={{ width: "100%", justifyContent: "center" }}
                                        href={`/checkout/${course.slug}`}
                                      >
                                        Renew course access
                                      </PaymentLink>
                                    ) : (
                                      <button
                                        type="button"
                                        className="button button-primary button-sm"
                                        style={{ width: "100%", justifyContent: "center" }}
                                        onClick={() => {
                                          handleOpenCourse(course.slug, next?.id || null);
                                        }}
                                      >
                                        <PlayCircle size={15} />
                                        <span>
                                          {course.progress === 100
                                            ? "Review course"
                                            : course.progress > 0
                                              ? "Continue learning"
                                              : "Start course"}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      ) : (
                        <div
                          key={courseFilter}
                          className="student-empty-state student-tab-panel-enter"
                        >
                          <div className="student-empty-icon">
                            <GraduationCap size={36} weight="duotone" aria-hidden="true" />
                          </div>
                          <h3>
                            {enrolledCourses.length === 0
                              ? "Your progress is empty"
                              : "No courses matching this filter"}
                          </h3>
                          <p>
                            {enrolledCourses.length === 0
                              ? "You are not enrolled in any courses yet. Explore our structured curriculum to begin"
                              : "Switch tabs above or browse all courses in the academy catalogue"}
                          </p>
                          <div className="student-empty-actions">
                            {enrolledCourses.length === 0 ? (
                              <button
                                type="button"
                                className="button button-primary button-sm"
                                onClick={() => handleSelectView("explore")}
                              >
                                Explore Courses
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="button button-secondary button-sm"
                                style={{ whiteSpace: "nowrap" }}
                                onClick={() => setCourseFilter("all")}
                              >
                                Show all courses
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =====================================================================
              VIEW: EXPLORE COURSES
              ===================================================================== */}
          {view === "explore" && (
            <div key="explore" className="student-tab-panel-enter">
              <StudentExplorePanel
                exploreQuery={exploreQuery}
                setExploreQuery={setExploreQuery}
                exploreLevel={exploreLevel}
                setExploreLevel={setExploreLevel}
                availableLevels={availableLevels}
                filteredExploreCourses={filteredExploreCourses}
                onSelectCoursesView={() => handleSelectView("courses")}
                onOpenCourse={handleOpenCourse}
                initialSelectedCourseSlug={lastExploreSlug || initialCourseSlug}
              />
            </div>
          )}

          {/* =====================================================================
              VIEW: BILLING & RECEIPTS
              ===================================================================== */}
          {view === "billing" && (
            <div key="billing" className="student-tab-panel-enter">
              <StudentBillingPanel
                orders={orders}
                syncing={billingSyncing}
                error={billingError}
                onRefresh={refreshBilling}
                onBrowseCourses={() => handleSelectView("explore")}
              />
            </div>
          )}

          {view === "community" && (
            <div key="community" className="student-tab-panel-enter">
              <CommunityWorkspace
                mode="student"
                currentUserId={user.id}
                canReply={enrolledCourses.length > 0}
                onUnreadChange={setCommunityUnread}
              />
            </div>
          )}

          {/* =====================================================================
              VIEW: PROFILE & SETTINGS
              ===================================================================== */}
          {view === "account" && (
            <div key="account" className="student-tab-panel-enter">
              <StudentProfilePanel
                user={user}
                local={local}
                loggingOut={loggingOut}
                onLogout={() => void logout()}
                onSelectCoursesView={() => handleSelectView("courses")}
              />
            </div>
          )}
        </div>
      </div>

      {/* Mobile navigation bar — visible on screens <= 900px */}
      <nav className="workspace-mobile-nav" aria-label="Student workspace navigation">
        <button
          type="button"
          className={view === "courses" ? "is-active" : ""}
          aria-current={view === "courses" ? "page" : undefined}
          onClick={(e) => handleSelectView("courses", e)}
        >
          <Books size={20} weight={view === "courses" ? "fill" : "regular"} />
          <span>My courses</span>
        </button>
        <button
          type="button"
          className={view === "community" ? "is-active" : ""}
          aria-current={view === "community" ? "page" : undefined}
          onClick={(e) => handleSelectView("community", e)}
        >
          <ChatsCircle size={20} weight={view === "community" ? "fill" : "regular"} />
          <span>Community</span>
        </button>
        <button
          type="button"
          className={view === "explore" ? "is-active" : ""}
          aria-current={view === "explore" ? "page" : undefined}
          onClick={(e) => handleSelectView("explore", e)}
        >
          <Compass size={20} weight={view === "explore" ? "fill" : "regular"} />
          <span>Explore</span>
        </button>
        <button
          type="button"
          className={view === "billing" ? "is-active" : ""}
          aria-current={view === "billing" ? "page" : undefined}
          onClick={(e) => handleSelectView("billing", e)}
        >
          <Receipt size={20} weight={view === "billing" ? "fill" : "regular"} />
          <span>Billing</span>
        </button>
        <button
          type="button"
          className={view === "account" ? "is-active" : ""}
          aria-current={view === "account" ? "page" : undefined}
          onClick={(e) => handleSelectView("account", e)}
        >
          <UserCircle size={20} weight={view === "account" ? "fill" : "regular"} />
          <span>Profile</span>
        </button>
      </nav>
    </main>
  );
}
