import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import HomePage from "../frontend/pages/home-page";
import { courses as sampleCourses } from "../frontend/content/courses";

vi.mock("next/font/google", () => ({
  Anton: () => ({ variable: "mock-anton-var", className: "mock-anton" }),
}));

vi.mock("../frontend/components/hero/DiwaliDecor", () => ({
  DiwaliDecor: () => null,
  DiwaliGreeting: () => null,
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

describe("Restored Landing Page with Mustang Hero Showcase & Zero Neon", () => {
  it("renders the Mustang hero showcase, cutout images, StatsGrid, and why pillars", () => {
    const { container } = render(
      <HomePage courses={sampleCourses} published={true} diwaliThemeActive={false} />,
    );

    expect(container.querySelector(".hero-track")).toBeTruthy();
    expect(container.querySelector(".hero-stage")).toBeTruthy();
    expect(container.querySelector(".hero-cutout-dark")).toHaveAttribute(
      "src",
      "/images/hero-dark.png",
    );
    expect(container.querySelector(".hero-cutout-light")).toHaveAttribute(
      "src",
      "/images/hero-light.png",
    );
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
