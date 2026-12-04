"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Books,
  Compass,
  Receipt,
  UserCircle,
  CaretDown,
  PlayCircle,
  Clock,
  GraduationCap,
} from "@phosphor-icons/react";
import { BullMark } from "./bull-mark";
import { CourseArtwork } from "./course-artwork";
const PurchasePlayer = dynamic(() =>
  import("./purchase-player").then((module) => module.PurchasePlayer),
);
import { ThemeToggle } from "./theme-toggle";
import { StudentExplorePanel } from "./student/student-explore-panel";
import { StudentBillingPanel } from "./student/student-billing-panel";
import { StudentProfilePanel } from "./student/student-profile-panel";
import { StudentAnnouncementTicker } from "./student/student-announcement-ticker";
import type {
  PurchaseUser,
  PurchaseCourse,
  PurchaseOrder,
  PurchaseLessonContent,
} from "../../shared/purchase";
import type { Announcement } from "../../shared/announcements";
import { accessExpiryLabel } from "../../shared/course-access";
import { useBillingOrders } from "../lib/use-billing-orders";
import { useHydrated } from "../lib/use-hydrated";

interface StudentDashboardProps {
  user: PurchaseUser;
  courses: PurchaseCourse[];
  allCourses?: PurchaseCourse[];
  orders: PurchaseOrder[];
  announcements?: Announcement[];
  initialView?: "courses" | "explore" | "billing" | "account";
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
  announcements = [],
  initialView = "courses",
  ordersOnly = false,
  local = false,
  initialCourseSlug,
  initialLessonId,
}: StudentDashboardProps) {
  const router = useRouter();
  const interactive = useHydrated();
  const [view, setView] = useState<"courses" | "explore" | "billing" | "account">(
    ordersOnly ? "billing" : initialView,
  );
  const [visitedViews, setVisitedViews] = useState<
    Set<"courses" | "explore" | "billing" | "account">
  >(() => new Set([ordersOnly ? "billing" : initialView]));
  const activateView = (targetView: "courses" | "explore" | "billing" | "account") => {
    setView(targetView);
    setVisitedViews((prev) => (prev.has(targetView) ? prev : new Set(prev).add(targetView)));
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

  // Admin Announcements state
  const [announcementsList, setAnnouncementsList] = useState<Announcement[]>(announcements);

  useEffect(() => {
    // If not passed initially or to ensure fresh data, fetch active announcements
    fetch("/api/announcements", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (data.announcements && Array.isArray(data.announcements)) {
          setAnnouncementsList(data.announcements);
        }
      })
      .catch(() => {});
  }, []);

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
    targetView: "courses" | "explore" | "billing" | "account",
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
    <main id="main-content" className="admin-page student-dashboard-page" inert={!interactive}>
      {/* =========================================================================
          LEFT SIDEBAR (Identical to Admin Workspace)
          ========================================================================= */}
      <aside className="admin-sidebar" aria-label="Student dashboard navigation">
        <Link href="/" className="admin-brand" aria-label="indianXtrade storefront">
          <BullMark className="admin-brand-mark" height={54} />
        </Link>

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
            onClick={(e) => handleSelectView("courses", e)}
            aria-current={view === "courses" ? "page" : undefined}
          >
            <Books size={18} weight={view === "courses" ? "fill" : "regular"} />
            <span>My courses</span>
            <span className="student-nav-badge">({enrolledCourses.length})</span>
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
            onClick={(e) => handleSelectView("billing", e)}
            aria-current={view === "billing" ? "page" : undefined}
          >
            <Receipt size={18} weight={view === "billing" ? "fill" : "regular"} />
            <span>Billing & receipts</span>
            <span className="student-nav-badge">({orders.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "account"}
            className={view === "account" ? "is-active" : ""}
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
            onClick={() => void logout()}
          >
            {loggingOut ? "Signing out…" : "Sign out"}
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

        <StudentAnnouncementTicker announcements={announcementsList} />

        {/* Inner Content Area */}
        <div className="student-main-content">
          {/* =====================================================================
              VIEW: MY COURSES (Combined Overview + Courses)
              ===================================================================== */}
          {visitedViews.has("courses") && (
            <div hidden={view !== "courses"} aria-hidden={view !== "courses"}>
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
                          color: "var(--danger, #ff4d4f)",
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
                      <h3 style={{ fontSize: "18px", margin: "0 0 8px" }}>Loading classroom...</h3>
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
                      <button
                        type="button"
                        className="button button-secondary button-sm"
                        onClick={() => handleSelectView("explore")}
                      >
                        <Compass size={15} />
                        <span>Explore catalogue</span>
                      </button>
                    </div>

                    {/* Top Bento Row: Metrics Summary + Active/Upgrade Spotlight */}
                    <div className="student-bento-row">
                      <section className="student-overview-card" aria-label="Learning metrics">
                        <div className="student-overview-head">
                          <h2>Hi {user.name}!</h2>
                          <p>Check out your metrics and continue your structured curriculum.</p>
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
                                : "Not sure where to start? Explore our structured trading tracks."}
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

                      <aside className="student-spotlight-card" aria-label="Featured program">
                        {featuredCourse ? (
                          <>
                            <span className="student-spotlight-badge">
                              {featuredCourse.owned ? "Active Program" : "Renewal Required"}
                            </span>
                            <h3>{featuredCourse.title}</h3>
                            <p>
                              {featuredCourse.progress}% completed ·{" "}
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
                                <Link
                                  className="button button-primary button-sm"
                                  href={`/checkout/${featuredCourse.slug}`}
                                >
                                  Renew access
                                </Link>
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <span className="student-spotlight-badge">Precision Academy</span>
                            <h3>Start Your Trading Track</h3>
                            <p>
                              Get structured access to price action modules, risk management, and
                              live Q&amp;A sessions.
                            </p>
                            <div className="student-spotlight-actions">
                              <button
                                type="button"
                                className="button button-primary button-sm"
                                onClick={() => handleSelectView("explore")}
                              >
                                Explore courses
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-sm"
                                onClick={() => handleSelectView("billing")}
                              >
                                View billing
                              </button>
                            </div>
                          </>
                        )}
                      </aside>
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
                        <div className="student-course-grid">
                          {filteredCourses.map((course) => {
                            const allLessons = course.modules.flatMap((m) => m.lessons);
                            const completedLessons = allLessons.filter((l) => l.completed).length;
                            const next = allLessons.find((l) => !l.completed) || allLessons[0];
                            const isExpired = !course.owned;

                            return (
                              <article className="student-course-card" key={course.id}>
                                <div
                                  className="student-course-card-thumb"
                                  style={{ cursor: isExpired ? "default" : "pointer" }}
                                  onClick={() => {
                                    if (!isExpired) {
                                      handleOpenCourse(course.slug, next?.id || null);
                                    }
                                  }}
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
                                  <span
                                    className={`student-course-status-badge ${
                                      isExpired ? "status-expired" : "status-active"
                                    }`}
                                  >
                                    {isExpired ? "Access expired" : "Active access"}
                                  </span>
                                </div>

                                <div className="student-course-card-body">
                                  <h4
                                    style={{ cursor: isExpired ? "default" : "pointer" }}
                                    onClick={() => {
                                      if (!isExpired) {
                                        handleOpenCourse(course.slug, next?.id || null);
                                      }
                                    }}
                                  >
                                    {course.title}
                                  </h4>
                                  <div className="student-course-meta-row">
                                    <span>
                                      <Clock size={14} />
                                      {course.accessExpiresAt
                                        ? accessExpiryLabel(course.accessExpiresAt)
                                        : "Unlimited"}
                                    </span>
                                    <span>·</span>
                                    <span>
                                      {completedLessons} / {allLessons.length} lessons
                                    </span>
                                  </div>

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
                                      <Link
                                        className="button button-primary button-sm"
                                        style={{ width: "100%", justifyContent: "center" }}
                                        href={`/checkout/${course.slug}`}
                                      >
                                        Renew course access
                                      </Link>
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
                        <div className="student-empty-state">
                          <div className="student-empty-icon">
                            <GraduationCap size={28} />
                          </div>
                          <h3>
                            {enrolledCourses.length === 0
                              ? "Your progress is empty"
                              : "No courses matching this filter"}
                          </h3>
                          <p>
                            {enrolledCourses.length === 0
                              ? "You are not enrolled in any courses yet. Explore our structured curriculum to begin."
                              : "Switch tabs above or browse all courses in the academy catalogue."}
                          </p>
                          <div className="student-empty-actions">
                            {enrolledCourses.length === 0 ? (
                              <>
                                <button
                                  type="button"
                                  className="button button-secondary button-sm"
                                  onClick={() => handleSelectView("billing")}
                                >
                                  View Billing
                                </button>
                                <button
                                  type="button"
                                  className="button button-primary button-sm"
                                  onClick={() => handleSelectView("explore")}
                                >
                                  Explore Courses
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="button button-secondary button-sm"
                                onClick={() => setCourseFilter("all")}
                              >
                                Show all enrolled courses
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
          {visitedViews.has("explore") && (
            <div hidden={view !== "explore"} aria-hidden={view !== "explore"}>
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
          {visitedViews.has("billing") && (
            <div hidden={view !== "billing"} aria-hidden={view !== "billing"}>
              <StudentBillingPanel
                orders={orders}
                syncing={billingSyncing}
                error={billingError}
                onRefresh={refreshBilling}
                onBrowseCourses={() => handleSelectView("explore")}
              />
            </div>
          )}

          {/* =====================================================================
              VIEW: PROFILE & SETTINGS
              ===================================================================== */}
          {visitedViews.has("account") && (
            <div hidden={view !== "account"} aria-hidden={view !== "account"}>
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
