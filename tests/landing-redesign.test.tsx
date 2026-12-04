import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import HomePage from "../frontend/pages/home-page";
import { courses as sampleCourses } from "../frontend/content/courses";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "mock-font-var", className: "mock-font" }),
}));

vi.mock("../frontend/components/hero/HeroAnnotations", () => ({
  HeroAnnotations: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="hero-annotations">{children}</div>
  ),
}));
vi.mock("../frontend/components/hero/AnnotatedChart", () => ({
  AnnotatedChart: () => <div data-testid="annotated-chart" />,
}));
vi.mock("../frontend/components/hero/TeacherNotes", () => ({
  TeacherNotes: () => <div data-testid="teacher-notes" />,
}));
vi.mock("../frontend/components/hero/DiwaliDecor", () => ({
  DiwaliDecor: () => null,
  DiwaliGreeting: () => null,
}));
vi.mock("../frontend/components/floating-card-marquee", () => ({
  FloatingCardMarquee: () => <div data-testid="floating-marquee" />,
}));
vi.mock("../frontend/components/progress-candlestick-chart", () => ({
  ProgressCandlestickChart: () => <div data-testid="progress-chart" />,
}));
vi.mock("../frontend/components/enroll-button", () => ({
  EnrollButton: () => <button type="button">Start learning</button>,
}));
vi.mock("../frontend/components/faq", () => ({
  Faq: () => <div data-testid="faq-list" />,
}));

describe("Restored Landing Page with FinGrad Typography & Zero Neon", () => {
  it("renders the original hero, annotations, floating marquee, StatsGrid, and why pillars", () => {
    const { container } = render(
      <HomePage courses={sampleCourses} published={true} diwaliThemeActive={false} />,
    );

    expect(screen.getByTestId("hero-annotations")).toBeInTheDocument();
    expect(screen.getByTestId("floating-marquee")).toBeInTheDocument();
    expect(screen.getByTestId("progress-chart")).toBeInTheDocument();
    expect(container.querySelector("#landing-title")).toBeTruthy();
    expect(container.querySelector("#about")).toBeTruthy();
    expect(container.querySelector("#courses")).toBeTruthy();
    expect(container.querySelector("#why")).toBeTruthy();
    expect(container.querySelector("#faq")).toBeTruthy();
    expect(container.querySelectorAll(".why-icon-badge")).toHaveLength(3);
  });

  it("contains zero hero-glow and zero legacy neon green tokens", () => {
    const { container } = render(
      <HomePage courses={sampleCourses} published={true} diwaliThemeActive={false} />,
    );
    expect(container.querySelector(".hero-glow")).toBeNull();

    const landingCss = fs.readFileSync(
      path.join(process.cwd(), "frontend", "styles", "landing.css"),
      "utf8",
    );
    expect(landingCss).not.toMatch(/#00df8f|#00b975|#00d28d|0,\s*223,\s*143|hero-glow/i);
  });
});
