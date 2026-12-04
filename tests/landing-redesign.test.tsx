import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import HomePage from "../frontend/pages/home-page";
import { courses as sampleCourses } from "../frontend/content/courses";

vi.mock("../frontend/components/hero/DiwaliDecor", () => ({
  DiwaliDecor: () => null,
  DiwaliGreeting: () => null,
}));
vi.mock("../frontend/components/enroll-button", () => ({
  EnrollButton: () => <button type="button">Start learning</button>,
}));
vi.mock("../frontend/components/faq", () => ({
  Faq: () => <div data-testid="faq-list" />,
}));

describe("Institutional Precision Landing Page", () => {
  it("renders the Split Institutional Hero with flagship program card and trust bar", () => {
    const { container } = render(
      <HomePage courses={sampleCourses} published={true} diwaliThemeActive={false} />,
    );

    expect(container.querySelector("#landing-title")).toBeTruthy();
    expect(container.querySelector(".hero-program-card")).toBeTruthy();
    expect(container.querySelector(".hero-trust-bar")).toBeTruthy();
    expect(container.querySelector("#courses")).toBeTruthy();
    expect(container.querySelector("#syllabus")).toBeTruthy();
    expect(container.querySelector("#about")).toBeTruthy();
    expect(container.querySelector("#tracks")).toBeTruthy();
    expect(container.querySelector("#faq")).toBeTruthy();
    expect(container.querySelectorAll(".bento-card")).toHaveLength(4);
  });

  it("filters courses interactively with level-filter pills", () => {
    render(<HomePage courses={sampleCourses} published={true} diwaliThemeActive={false} />);

    const beginnerBtn = screen.getByRole("button", { name: "Beginner Track" });
    const allBtn = screen.getByRole("button", { name: "All Programs" });
    expect(allBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(beginnerBtn);
    expect(beginnerBtn).toHaveAttribute("aria-pressed", "true");
    expect(allBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(allBtn);
    expect(allBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("switches curriculum modules in the interactive syllabus explorer", () => {
    render(<HomePage courses={sampleCourses} published={true} diwaliThemeActive={false} />);

    const riskTab = screen.getByRole("tab", { name: /Module 3 · Risk/i });
    fireEvent.click(riskTab);
    expect(riskTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByText("Position Sizing, Expectancy & Capital Preservation"),
    ).toBeInTheDocument();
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
