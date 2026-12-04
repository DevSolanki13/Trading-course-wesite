"use client";

import { useState } from "react";
import { CheckCircle, Clock, Stack } from "@phosphor-icons/react";
import { CourseCard } from "./course-card";
import type { Course } from "../content/courses";

type LevelFilter = "all" | "beginner" | "advanced";

export function LandingCourseFilter({ courses }: { courses: Course[] }) {
  const [filter, setFilter] = useState<LevelFilter>("all");

  const filtered = courses.filter((course) => {
    if (filter === "all") return true;
    const level = (course.level || "").toLowerCase();
    const slug = course.slug.toLowerCase();
    if (filter === "beginner") {
      return level.includes("beginner") || slug.includes("basic");
    }
    return level.includes("advanced") || level.includes("intermediate") || slug.includes("advance");
  });

  const visibleCourses = filtered.length > 0 ? filtered : courses;

  return (
    <div className="landing-course-filter-wrap">
      <div className="landing-filter-pills" role="group" aria-label="Filter courses by level">
        <button
          type="button"
          className={`landing-filter-pill ${filter === "all" ? "is-active" : ""}`}
          aria-pressed={filter === "all"}
          onClick={() => setFilter("all")}
        >
          All Programs
        </button>
        <button
          type="button"
          className={`landing-filter-pill ${filter === "beginner" ? "is-active" : ""}`}
          aria-pressed={filter === "beginner"}
          onClick={() => setFilter("beginner")}
        >
          Beginner Track
        </button>
        <button
          type="button"
          className={`landing-filter-pill ${filter === "advanced" ? "is-active" : ""}`}
          aria-pressed={filter === "advanced"}
          onClick={() => setFilter("advanced")}
        >
          Advanced + Live Q&amp;A
        </button>
      </div>

      <div className="course-grid">
        {visibleCourses.map((course) => (
          <CourseCard key={course.slug} course={course} />
        ))}
      </div>
    </div>
  );
}

const SYLLABUS_MODULES = [
  {
    id: "structure",
    tab: "Module 1 · Structure",
    title: "Market Structure & Multi-Timeframe Context",
    duration: "Foundation",
    summary:
      "Learn how institutional trends form, how higher-timeframe bias governs intraday setups, and how to read supply and demand zones without indicator clutter.",
    outcomes: [
      "Identify primary trend, range, and transition phases on clean price charts",
      "Map key weekly and daily support/resistance levels before market open",
      "Filter out low-probability choppy sessions using timeframe alignment",
    ],
  },
  {
    id: "price-action",
    tab: "Module 2 · Setups",
    title: "High-Probability Price Action & Volume Confirmation",
    duration: "Core Execution",
    summary:
      "Master repeatable entry triggers around key levels—breakout retests, failed breakdowns, and momentum pullbacks—backed by volume behavior.",
    outcomes: [
      "Distinguish genuine breakouts from liquidity sweeps and bull/bear traps",
      "Define exact entry triggers, stop placement, and logical target zones",
      "Analyze candlestick body-to-wick ratios in context rather than isolation",
    ],
  },
  {
    id: "risk",
    tab: "Module 3 · Risk",
    title: "Position Sizing, Expectancy & Capital Preservation",
    duration: "Risk Framework",
    summary:
      "Build a mathematical risk framework so no single losing trade or drawdown week can knock you out of the market.",
    outcomes: [
      "Calculate exact lot/share quantity from fixed account risk per trade",
      "Manage risk-to-reward ratios, partial profit booking, and trailing stops",
      "Set daily and weekly max-loss rules to protect capital during drawdowns",
    ],
  },
  {
    id: "psychology",
    tab: "Module 4 · Execution",
    title: "Trading Psychology, Journaling & Live Q&A",
    duration: "Mastery",
    summary:
      "Turn knowledge into repeatable execution through structured trade journaling, rule-adherence audits, and live Q&A walkthroughs.",
    outcomes: [
      "Eliminate revenge trading, FOMO entries, and premature exits",
      "Maintain a repeatable post-market review checklist after every session",
      "Bring real chart questions to weekly live Q&A sessions (Advanced Track)",
    ],
  },
] as const;

export function LandingSyllabusExplorer() {
  const [activeId, setActiveId] = useState<(typeof SYLLABUS_MODULES)[number]["id"]>("structure");
  const active = SYLLABUS_MODULES.find((m) => m.id === activeId) || SYLLABUS_MODULES[0];

  return (
    <div className="syllabus-explorer">
      <div className="syllabus-tabs" role="tablist" aria-label="Curriculum modules">
        {SYLLABUS_MODULES.map((mod) => {
          const isSelected = mod.id === active.id;
          return (
            <button
              key={mod.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`syllabus-tab ${isSelected ? "is-active" : ""}`}
              onClick={() => setActiveId(mod.id)}
            >
              {mod.tab}
            </button>
          );
        })}
      </div>

      <div className="syllabus-panel" role="tabpanel">
        <div className="syllabus-panel-meta">
          <span className="syllabus-meta-pill">
            <Stack size={14} weight="bold" aria-hidden="true" />
            <span>{active.duration}</span>
          </span>
          <span className="syllabus-meta-pill">
            <Clock size={14} weight="bold" aria-hidden="true" />
            <span>Hindi Video + Structured Notes</span>
          </span>
        </div>

        <h3>{active.title}</h3>
        <p className="syllabus-summary">{active.summary}</p>

        <ul className="syllabus-outcomes">
          {active.outcomes.map((item) => (
            <li key={item}>
              <CheckCircle size={17} weight="fill" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
