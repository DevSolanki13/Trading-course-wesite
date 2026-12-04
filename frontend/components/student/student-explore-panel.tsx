"use client";

import { useState, useEffect } from "react";
import { PaymentLink } from "../payment-link";
import {
  MagnifyingGlass,
  Check,
  CheckCircle,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Clock,
  ShieldCheck,
  Play,
  LockSimple,
  GraduationCap,
  ListChecks,
  CaretDown,
} from "@phosphor-icons/react";
import { CourseArtwork } from "../course-artwork";
import { getCourse } from "../../content/courses";
import type { PurchaseCourse } from "../../../shared/purchase";

export interface StudentExplorePanelProps {
  exploreQuery: string;
  setExploreQuery: (q: string) => void;
  exploreLevel: string;
  setExploreLevel: (level: string) => void;
  availableLevels: string[];
  filteredExploreCourses: PurchaseCourse[];
  onSelectCoursesView: () => void;
  onOpenCourse: (slug: string, lessonId?: string | null) => void;
  initialSelectedCourseSlug?: string | null;
}

export function StudentExplorePanel({
  exploreQuery,
  setExploreQuery,
  exploreLevel,
  setExploreLevel,
  availableLevels,
  filteredExploreCourses,
  onSelectCoursesView,
  onOpenCourse,
  initialSelectedCourseSlug = null,
}: StudentExplorePanelProps) {
  const [selectedCourseSlug, setSelectedCourseSlug] = useState<string | null>(
    initialSelectedCourseSlug || null,
  );
  const [exploreSort, setExploreSort] = useState<"recommended" | "price-asc" | "price-desc">(
    "recommended",
  );
  const [expandedModuleKeys, setExpandedModuleKeys] = useState<string[] | null>(null);

  const sortedExploreCourses = [...filteredExploreCourses].sort((a, b) => {
    if (exploreSort === "price-asc") return a.price - b.price;
    if (exploreSort === "price-desc") return b.price - a.price;
    return 0;
  });

  // Sync with browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        setSelectedCourseSlug(params.get("course"));
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleOpenDetail = (slug: string) => {
    setSelectedCourseSlug(slug);
    setExpandedModuleKeys(null);
    if (typeof window !== "undefined") {
      window.history.pushState(
        null,
        "",
        `/dashboard?view=explore&course=${encodeURIComponent(slug)}`,
      );
    }
  };

  const handleBackToCatalog = () => {
    setSelectedCourseSlug(null);
    setExpandedModuleKeys(null);
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", "/dashboard?view=explore");
    }
  };

  const selectedCourse = selectedCourseSlug
    ? filteredExploreCourses.find((c) => c.slug === selectedCourseSlug)
    : null;

  // =========================================================================
  // VIEW: COURSE DETAIL (Within Explore Courses Workspace)
  // =========================================================================
  if (selectedCourse) {
    const meta = getCourse(selectedCourse.slug);
    const priceInRupees = Math.round(selectedCourse.price / 100);
    const totalLessons = selectedCourse.modules.flatMap((m) => m.lessons).length;
    const totalDurationSeconds = selectedCourse.modules
      .flatMap((m) => m.lessons)
      .reduce((sum, l) => sum + (l.duration || 0), 0);
    const durHours = Math.floor(totalDurationSeconds / 3600);
    const durMins = Math.floor((totalDurationSeconds % 3600) / 60);
    const durationLabel =
      durHours > 0 ? `${durHours}h ${durMins}m` : durMins > 0 ? `${durMins}m` : "6h 30m";

    const previewLesson =
      selectedCourse.modules.flatMap((m) => m.lessons).find((l) => l.preview) ||
      selectedCourse.modules[0]?.lessons[0];

    const outcomes =
      meta?.outcomes && meta.outcomes.length
        ? meta.outcomes
        : [
            "Master stock market foundations and chart reading context",
            "Identify market trends, support & resistance levels accurately",
            "Learn high-probability price action entry and exit setups",
            "Develop strict risk management and disciplined execution",
          ];

    const audience =
      meta?.audience ||
      "Traders and learners who want a structured, disciplined, and rule-based trading method in Hindi.";

    const prerequisites =
      meta?.prerequisites ||
      "No prior trading experience required. An open mind and dedication to practice.";

    const isAdvancedLevel =
      selectedCourse.level?.toLowerCase() === "advanced" ||
      selectedCourse.slug.startsWith("advance-course");

    const prerequisiteList =
      meta?.prerequisiteList && meta.prerequisiteList.length
        ? meta.prerequisiteList
        : isAdvancedLevel
          ? [
              "Familiarity with basic candlestick anatomy (bullish/bearish bodies, wicks, pinbars)",
              "Understanding of market trends, swing highs/lows, and basic support & resistance levels",
              "Experience executing basic market orders and setting protective stop-loss limits",
              "Readiness to transition from retail indicator noise to institutional order flow & liquidity logic",
            ]
          : [
              "No prior stock market or financial trading experience required — starts from ground zero",
              "A smartphone, tablet, or laptop with internet access to study charts and streaming lessons",
              "Free TradingView account (or your broker's charting terminal) to practice identifying price action",
              "Commitment to follow disciplined risk management, capital protection, and pre-trade rules",
            ];

    const prerequisiteSummary = isAdvancedLevel
      ? "Basic Candlesticks & Support/Resistance"
      : "None required (Beginner-friendly)";

    const artworkKind =
      selectedCourse.slug.includes("advance-course") || selectedCourse.slug.includes("price")
        ? "structure"
        : selectedCourse.slug.includes("risk")
          ? "risk"
          : "foundations";

    return (
      <div className="student-explore-detail-wrapper">
        {/* Navigation Breadcrumb & Back Action */}
        <div className="student-explore-detail-nav">
          <button
            type="button"
            className="student-explore-back-btn"
            onClick={handleBackToCatalog}
            aria-label="Back to explore courses list"
          >
            <ArrowLeft size={16} />
            <span>Back to explore courses</span>
          </button>
          <div className="student-explore-breadcrumb">
            <span onClick={handleBackToCatalog} style={{ cursor: "pointer" }}>
              Explore courses
            </span>
            <span className="sep">/</span>
            <strong>{selectedCourse.title}</strong>
          </div>
        </div>

        {/* Hero Header Banner */}
        <div className="student-explore-detail-hero">
          <div className="student-explore-detail-tags">
            <span className="student-explore-level-badge">{selectedCourse.level}</span>
            <span className="student-badge-pill">Hindi audio & notes</span>
            <span className="student-badge-pill">
              {selectedCourse.accessPeriod} {selectedCourse.accessUnit} full access
            </span>
            <span className="student-badge-pill">Prerequisites: {prerequisiteSummary}</span>
          </div>

          <h1 className="student-explore-detail-title">{selectedCourse.title}</h1>
          <p className="student-explore-detail-desc">{selectedCourse.description}</p>

          <div className="student-explore-detail-meta-row">
            <span>
              <BookOpen size={16} />
              <strong>{totalLessons}</strong> lessons
            </span>
            <span>
              <Clock size={16} />
              <strong>{durationLabel}</strong> duration
            </span>
            <span>
              <ShieldCheck size={16} />
              <strong>7-day</strong> refund protected
            </span>
          </div>
        </div>

        {/* Two-Column Responsive Layout */}
        <div className="student-explore-detail-grid">
          {/* Main Content (Left) */}
          <div className="student-explore-detail-main">
            {/* What you'll learn */}
            <div className="student-detail-card">
              <div className="student-detail-card-head">
                <GraduationCap size={22} color="var(--cobalt, var(--accent))" />
                <div>
                  <h3>What you’ll master in this course</h3>
                  <p className="student-detail-subtext">
                    Core principles and practical execution strategies covered in this curriculum
                  </p>
                </div>
              </div>
              <ul className="student-detail-outcomes-list">
                {outcomes.map((item, idx) => (
                  <li key={idx}>
                    <CheckCircle size={18} weight="fill" color="var(--cobalt, var(--accent))" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Course Prerequisites & Requirements Card */}
            <div className="student-detail-card">
              <div className="student-detail-card-head">
                <ListChecks size={22} color="var(--cobalt, var(--accent))" />
                <div>
                  <h3>Course Prerequisites & Requirements</h3>
                  <p className="student-detail-subtext">
                    What you should know or prepare before starting this curriculum
                  </p>
                </div>
              </div>
              <ul className="student-detail-outcomes-list">
                {prerequisiteList.map((item, idx) => (
                  <li key={idx}>
                    <CheckCircle size={18} weight="fill" color="var(--cobalt, var(--accent))" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Course Curriculum */}
            <div className="student-detail-card">
              <div className="student-detail-card-head student-curriculum-card-head">
                <div className="student-curriculum-head-left">
                  <BookOpen size={22} color="var(--cobalt, var(--accent))" />
                  <div>
                    <h3>Course Curriculum</h3>
                    <p
                      className="student-detail-subtext"
                      style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}
                    >
                      <span>{selectedCourse.modules.length} modules</span>
                      <span>{totalLessons} lessons</span>
                      <span>Hindi instruction</span>
                    </p>
                  </div>
                </div>
                {selectedCourse.modules.length > 1 &&
                  (() => {
                    const allKeys = selectedCourse.modules.map((m, idx) => m.id || String(idx));
                    const activeKeys =
                      expandedModuleKeys === null
                        ? allKeys[0]
                          ? [allKeys[0]]
                          : []
                        : expandedModuleKeys;
                    const allOpen = allKeys.every((k) => activeKeys.includes(k));
                    return (
                      <button
                        type="button"
                        className="student-curriculum-expand-btn"
                        onClick={() => setExpandedModuleKeys(allOpen ? [] : allKeys)}
                      >
                        {allOpen ? "Collapse all" : "Expand all"}
                      </button>
                    );
                  })()}
              </div>

              <div className="student-curriculum-modules">
                {selectedCourse.modules.map((m, mIdx) => {
                  const moduleKey = m.id || String(mIdx);
                  const defaultFirstKey =
                    selectedCourse.modules[0]?.id || (selectedCourse.modules[0] ? "0" : "");
                  const activeKeys =
                    expandedModuleKeys === null
                      ? defaultFirstKey
                        ? [defaultFirstKey]
                        : []
                      : expandedModuleKeys;
                  const isExpanded = activeKeys.includes(moduleKey);
                  const moduleSeconds = m.lessons.reduce((sum, l) => sum + (l.duration || 0), 0);
                  const moduleMins = Math.round(moduleSeconds / 60);

                  return (
                    <div className="student-curriculum-module" key={moduleKey}>
                      <button
                        type="button"
                        className="student-curriculum-module-head student-curriculum-module-toggle"
                        aria-expanded={isExpanded}
                        onClick={() => {
                          const base =
                            expandedModuleKeys === null
                              ? defaultFirstKey
                                ? [defaultFirstKey]
                                : []
                              : expandedModuleKeys;
                          setExpandedModuleKeys(
                            base.includes(moduleKey)
                              ? base.filter((k) => k !== moduleKey)
                              : [...base, moduleKey],
                          );
                        }}
                      >
                        <div>
                          <span className="student-curriculum-module-num">Module {mIdx + 1}</span>
                          <h4 className="student-curriculum-module-title">{m.title}</h4>
                        </div>
                        <span className="student-curriculum-module-meta">
                          <span className="student-curriculum-lesson-count">
                            {m.lessons.length} {m.lessons.length === 1 ? "lesson" : "lessons"}
                            {moduleMins > 0 ? ` (${moduleMins}m)` : ""}
                          </span>
                          <CaretDown
                            size={16}
                            className={`student-curriculum-caret ${isExpanded ? "is-open" : ""}`}
                            aria-hidden="true"
                          />
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="student-curriculum-lessons-list">
                          {m.lessons.map((lesson, lIdx) => {
                            const min = Math.floor(lesson.duration / 60);
                            const sec = String(lesson.duration % 60).padStart(2, "0");
                            const durStr = `${min}:${sec}`;

                            return (
                              <div
                                className={`student-curriculum-lesson-item ${lesson.preview ? "is-preview-playable" : ""}`}
                                key={lesson.id || lIdx}
                                onClick={() => {
                                  if (lesson.preview) {
                                    onOpenCourse(selectedCourse.slug, lesson.id);
                                  }
                                }}
                                style={lesson.preview ? { cursor: "pointer" } : undefined}
                                role={lesson.preview ? "button" : undefined}
                                tabIndex={lesson.preview ? 0 : undefined}
                                onKeyDown={(e) => {
                                  if (lesson.preview && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault();
                                    onOpenCourse(selectedCourse.slug, lesson.id);
                                  }
                                }}
                              >
                                <div className="student-curriculum-lesson-info">
                                  {lesson.preview ? (
                                    <Play
                                      size={16}
                                      weight="fill"
                                      color="var(--cobalt, var(--accent))"
                                    />
                                  ) : (
                                    <LockSimple size={16} color="var(--muted)" />
                                  )}
                                  <span className="student-curriculum-lesson-title">
                                    {lesson.title}
                                  </span>
                                  {lesson.preview && (
                                    <span className="student-preview-pill">Free preview</span>
                                  )}
                                </div>
                                <span className="student-curriculum-lesson-dur">{durStr}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Audience & Overview */}
            <div className="student-detail-card">
              <div className="student-detail-two-col">
                <div>
                  <h4>Who this course is for</h4>
                  <p>{audience}</p>
                </div>
                <div>
                  <h4>Before you begin</h4>
                  <p>{prerequisites}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Sidebar / Sticky Enrollment Card (Right) */}
          <div className="student-explore-detail-sidebar">
            <div className="student-enroll-card">
              <div className="student-enroll-thumb">
                {selectedCourse.thumbnail ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={selectedCourse.thumbnail} alt={selectedCourse.title} />
                ) : (
                  <CourseArtwork kind={artworkKind} />
                )}
              </div>

              <div className="student-enroll-body">
                <div className="student-enroll-pricing">
                  <span className="student-enroll-price-label">Program Enrollment</span>
                  <div className="student-enroll-price-val">
                    ₹{priceInRupees.toLocaleString("en-IN")}
                    <span className="student-enroll-tax-hint">One-time payment · Full access</span>
                  </div>
                </div>

                <div className="student-enroll-actions">
                  {selectedCourse.owned ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ width: "100%", justifyContent: "center", padding: "14px" }}
                      onClick={() => {
                        onSelectCoursesView();
                        const firstLesson =
                          selectedCourse.modules
                            .flatMap((m) => m.lessons)
                            .find((l) => !l.completed) || selectedCourse.modules[0]?.lessons[0];
                        onOpenCourse(selectedCourse.slug, firstLesson?.id || null);
                      }}
                    >
                      <CheckCircle size={18} color="var(--cobalt, var(--accent))" />
                      <span>Open classroom</span>
                    </button>
                  ) : (
                    <>
                      <PaymentLink
                        className="button button-primary"
                        style={{
                          width: "100%",
                          justifyContent: "center",
                          padding: "14px 18px",
                          fontSize: "15px",
                          fontWeight: 650,
                        }}
                        href={`/checkout/${selectedCourse.slug}`}
                      >
                        <span>Enroll for ₹{priceInRupees.toLocaleString("en-IN")}</span>
                        <ArrowRight size={17} />
                      </PaymentLink>
                      {previewLesson && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{
                            width: "100%",
                            justifyContent: "center",
                            padding: "12px 16px",
                            fontSize: "14px",
                            fontWeight: 600,
                            marginTop: "8px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "8px",
                          }}
                          onClick={() => onOpenCourse(selectedCourse.slug, previewLesson.id)}
                        >
                          <Play size={15} weight="fill" />
                          <span>Watch a free lesson</span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                <ul className="student-enroll-features-list">
                  <li>
                    <Check size={16} color="var(--cobalt, var(--accent))" />
                    <span>
                      Full access for {selectedCourse.accessPeriod} {selectedCourse.accessUnit}
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="var(--cobalt, var(--accent))" />
                    <span>
                      {totalLessons} detailed lessons across {selectedCourse.modules.length} modules
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="var(--cobalt, var(--accent))" />
                    <span>Hindi audio instruction & worked chart examples</span>
                  </li>
                  <li>
                    <Check size={16} color="var(--cobalt, var(--accent))" />
                    <span>Prerequisites: {prerequisiteSummary}</span>
                  </li>
                  <li>
                    <Check size={16} color="var(--cobalt, var(--accent))" />
                    <span>Instant access upon payment confirmation</span>
                  </li>
                  <li>
                    <Check size={16} color="var(--cobalt, var(--accent))" />
                    <span>7-day refund policy protection</span>
                  </li>
                </ul>

                <div className="student-enroll-trust-badge">
                  <LockSimple size={14} color="var(--muted)" />
                  <span>Secure checkout via UPI</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW: CATALOGUE GRID (Default Explore View)
  // =========================================================================
  return (
    <div>
      <div className="student-page-title-row">
        <div>
          <h1>Explore Courses</h1>
          <p>Discover structured trading programs, candlestick analysis, and risk management</p>
        </div>
      </div>

      {/* Search, Level Filter Chips & Sort Toolbar */}
      <div className="student-explore-toolbar">
        <div className="student-search-input-wrap">
          <MagnifyingGlass size={18} className="student-search-icon" />
          <input
            type="text"
            value={exploreQuery}
            onChange={(e) => setExploreQuery(e.target.value)}
            placeholder="Search courses"
            aria-label="Search courses"
          />
        </div>
        <div className="student-explore-controls">
          <span className="student-explore-result-count">
            Showing {sortedExploreCourses.length}{" "}
            {sortedExploreCourses.length === 1 ? "course" : "courses"}
          </span>
          <select
            className="student-sort-select"
            value={exploreSort}
            onChange={(e) =>
              setExploreSort(e.target.value as "recommended" | "price-asc" | "price-desc")
            }
            aria-label="Sort explore courses"
          >
            <option value="recommended">Recommended</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {availableLevels.length > 0 && (
        <div className="student-explore-level-chips" role="group" aria-label="Filter by level">
          <button
            type="button"
            className={`student-explore-chip ${exploreLevel === "all" ? "is-active" : ""}`}
            onClick={() => setExploreLevel("all")}
            aria-pressed={exploreLevel === "all"}
          >
            All levels
          </button>
          {availableLevels.map((lvl) => {
            const val = lvl.toLowerCase();
            const active = exploreLevel === val;
            return (
              <button
                key={val}
                type="button"
                className={`student-explore-chip ${active ? "is-active" : ""}`}
                onClick={() => setExploreLevel(val)}
                aria-pressed={active}
              >
                {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
              </button>
            );
          })}
        </div>
      )}

      {/* Courses Catalogue Grid */}
      {sortedExploreCourses.length ? (
        <div className="student-course-grid">
          {sortedExploreCourses.map((c) => {
            const isOwned = c.owned;
            const priceInRupees = Math.round(c.price / 100);
            const artworkKind =
              c.slug.includes("advance-course") || c.slug.includes("price")
                ? "structure"
                : c.slug.includes("risk")
                  ? "risk"
                  : "foundations";

            return (
              <article className="student-explore-card" key={c.id}>
                <div className="student-explore-card-thumb">
                  <button
                    type="button"
                    className="student-course-thumb-trigger"
                    onClick={() =>
                      isOwned
                        ? (() => {
                            onSelectCoursesView();
                            const firstLesson =
                              c.modules.flatMap((m) => m.lessons).find((l) => !l.completed) ||
                              c.modules[0]?.lessons[0];
                            onOpenCourse(c.slug, firstLesson?.id || null);
                          })()
                        : handleOpenDetail(c.slug)
                    }
                    aria-label={`View details for ${c.title}`}
                  >
                    {c.thumbnail ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={c.thumbnail} alt={c.title} />
                    ) : (
                      <CourseArtwork kind={artworkKind} />
                    )}
                  </button>
                  <span className="student-explore-price-tag">
                    ₹{priceInRupees.toLocaleString("en-IN")}
                  </span>
                </div>

                <div className="student-explore-card-body">
                  <span className="student-explore-level-badge">{c.level}</span>
                  <h4>
                    <button
                      type="button"
                      className="student-course-title-trigger"
                      onClick={() => handleOpenDetail(c.slug)}
                    >
                      {c.title}
                    </button>
                  </h4>
                  <p>{c.description}</p>

                  <div className="student-explore-meta-row">
                    <span>
                      <BookOpen size={14} />
                      {c.modules.flatMap((m) => m.lessons).length} lessons
                    </span>
                    <span>
                      <Clock size={14} />
                      {c.accessPeriod} {c.accessUnit} access
                    </span>
                  </div>

                  <div className="student-explore-card-footer">
                    {isOwned ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ width: "100%", justifyContent: "center" }}
                        onClick={() => {
                          onSelectCoursesView();
                          const firstLesson =
                            c.modules.flatMap((m) => m.lessons).find((l) => !l.completed) ||
                            c.modules[0]?.lessons[0];
                          onOpenCourse(c.slug, firstLesson?.id || null);
                        }}
                      >
                        <CheckCircle size={16} color="var(--cobalt, var(--accent))" />
                        <span>Open course</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ width: "100%", justifyContent: "center" }}
                        onClick={() => handleOpenDetail(c.slug)}
                      >
                        <span>View course</span>
                        <ArrowRight size={16} />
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
          <h3>No courses match your query</h3>
          <p>Try searching with different terms or reset the level filter.</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setExploreQuery("");
              setExploreLevel("all");
            }}
          >
            Reset filters
          </button>
        </div>
      )}
    </div>
  );
}
