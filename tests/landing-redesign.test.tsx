import fs from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import HomePage from "../frontend/pages/home-page";
import { courses as sampleCourses, formatPrice } from "../frontend/content/courses";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "mock-headline-font" }),
}));

vi.mock("../frontend/components/auth-provider", () => ({
  useAuth: () => ({ user: null, ready: true }),
}));

describe("Landing Page Institutional Redesign", () => {
  it("renders the Split Masterclass Theater hero with featured program snapshot card", () => {
    render(<HomePage diwaliThemeActive={false} />);

    const title = document.getElementById("landing-title");
    expect(title).toBeInTheDocument();

    const snapshotCard = screen.getByLabelText("Featured program snapshot");
    expect(snapshotCard).toBeInTheDocument();

    const featured = sampleCourses[0];
    expect(within(snapshotCard).getByText(featured.title)).toBeInTheDocument();
    expect(within(snapshotCard).getByText(featured.level)).toBeInTheDocument();
    expect(within(snapshotCard).getByText(`${featured.lessons} lessons`)).toBeInTheDocument();
    expect(within(snapshotCard).getByText(featured.duration)).toBeInTheDocument();
    expect(within(snapshotCard).getByText(formatPrice(featured.price))).toBeInTheDocument();

    const syllabusLink = within(snapshotCard).getByRole("link", { name: /Inspect syllabus/i });
    expect(syllabusLink).toHaveAttribute("href", `/courses/${featured.slug}`);
  });

  it("filters courses interactively with level-filter pills", async () => {
    const user = userEvent.setup();
    render(<HomePage diwaliThemeActive={false} />);

    const coursesSection = document.getElementById("courses");
    expect(coursesSection).toBeInTheDocument();
    const scoped = within(coursesSection!);

    const allPill = scoped.getByRole("button", { name: "All Programs" });
    const beginnerPill = scoped.getByRole("button", { name: "Beginner" });
    const advancedPill = scoped.getByRole("button", { name: "Advanced + Live Q&A" });

    expect(allPill).toHaveAttribute("aria-pressed", "true");
    expect(scoped.getAllByRole("article")).toHaveLength(2);

    await user.click(beginnerPill);
    expect(beginnerPill).toHaveAttribute("aria-pressed", "true");
    expect(allPill).toHaveAttribute("aria-pressed", "false");
    expect(scoped.getAllByRole("article")).toHaveLength(1);
    expect(scoped.getByText("Basic to Advance")).toBeInTheDocument();
    expect(scoped.queryByText("Advance course with Live QNA")).not.toBeInTheDocument();

    await user.click(advancedPill);
    expect(advancedPill).toHaveAttribute("aria-pressed", "true");
    expect(scoped.getAllByRole("article")).toHaveLength(1);
    expect(scoped.getByText("Advance course with Live QNA")).toBeInTheDocument();
    expect(scoped.queryByText("Basic to Advance")).not.toBeInTheDocument();

    await user.click(allPill);
    expect(scoped.getAllByRole("article")).toHaveLength(2);
  });

  it("renders Who Should Enroll track cards and 4-pillar curriculum breakdown (01-04)", () => {
    render(<HomePage diwaliThemeActive={false} />);

    const aboutSection = document.getElementById("about");
    expect(aboutSection).toBeInTheDocument();
    const scoped = within(aboutSection!);

    expect(scoped.getByText("WHO SHOULD ENROLL")).toBeInTheDocument();
    expect(scoped.getByText("BEGINNER TRACK")).toBeInTheDocument();
    expect(scoped.getByText("ADVANCED + LIVE Q&A")).toBeInTheDocument();

    expect(scoped.getByText("4-PILLAR CURRICULUM BREAKDOWN")).toBeInTheDocument();
    expect(scoped.getByText("01")).toBeInTheDocument();
    expect(scoped.getByText("02")).toBeInTheDocument();
    expect(scoped.getByText("03")).toBeInTheDocument();
    expect(scoped.getByText("04")).toBeInTheDocument();
  });

  it("contains zero hero-glow or legacy neon green tokens in DOM and source files", () => {
    const { container } = render(<HomePage diwaliThemeActive={false} />);
    expect(container.querySelector(".hero-glow")).toBeNull();
    expect(container.querySelector(".stat-green")).toBeNull();

    const root = process.cwd();
    const landingCss = fs.readFileSync(path.join(root, "frontend/styles/landing.css"), "utf8");
    const homePageTsx = fs.readFileSync(path.join(root, "frontend/pages/home-page.tsx"), "utf8");

    for (const forbidden of ["hero-glow", "#00df8f", "#00b975", "0, 223, 143", "#00d28d"]) {
      expect(landingCss.toLowerCase()).not.toContain(forbidden.toLowerCase());
      expect(homePageTsx.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });
});
