"use client";

import { useState } from "react";
import type { Course } from "../content/courses";
import { CourseCard } from "./course-card";

type FilterKey = "all" | "beginner" | "advanced";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All Programs" },
  { key: "beginner", label: "Beginner" },
  { key: "advanced", label: "Advanced + Live Q&A" },
];

function matchesFilter(course: Course, filter: FilterKey): boolean {
  if (filter === "all") return true;
  const level = course.level.toLowerCase();
  const title = course.title.toLowerCase();
  if (filter === "beginner") return level.includes("beginner");
  return level.includes("advanced") || title.includes("live");
}

export function CourseFilterGrid({ courses }: { courses: Course[] }) {
  const [activeFilter, setActiveFilter] = useState<FilterKey>("all");
  const visibleCourses = courses.filter((course) => matchesFilter(course, activeFilter));

  return (
    <div className="course-filter-section">
      <div className="course-filter-pills" role="group" aria-label="Filter programs by level">
        {FILTERS.map((filter) => {
          const isActive = activeFilter === filter.key;
          return (
            <button
              key={filter.key}
              type="button"
              className={`course-filter-pill${isActive ? " is-active" : ""}`}
              aria-pressed={isActive}
              onClick={() => setActiveFilter(filter.key)}
            >
              {filter.label}
            </button>
          );
        })}
      </div>
      {visibleCourses.length > 0 ? (
        <div className="course-grid">
          {visibleCourses.map((course) => (
            <CourseCard key={course.slug} course={course} />
          ))}
        </div>
      ) : (
        <p className="course-filter-empty">No programs match the selected level.</p>
      )}
    </div>
  );
}
