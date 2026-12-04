import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CourseEditor } from "../frontend/components/admin/course-editor";
import { CourseManager } from "../frontend/components/admin/course-manager";
import { adminApi, clearAdminApiCache } from "../frontend/lib/admin-api";
import type { AdminCourse } from "../shared/admin";

const mockFetch = vi.fn();

const courseId = "11111111-1111-4111-8111-111111111111";
const secondCourseId = "22222222-2222-4222-8222-222222222222";

function makeCourse(overrides: Partial<AdminCourse> = {}): AdminCourse {
  return {
    id: courseId,
    version: 1,
    slug: "market-basics",
    title: "Market Basics",
    description: "Original description",
    price_paise: 10000,
    sale_price_paise: 8000,
    access_period: 1,
    access_unit: "months",
    language: "Hindi",
    level: "beginner",
    status: "draft",
    thumbnail_url: null,
    outcomes: ["Understand market structure"],
    audience: "Beginners",
    prerequisites: "None",
    artwork: "foundations",
    modules: [
      {
        id: "mod-1",
        title: "Module 1",
        position: 0,
        lessons: [],
      },
    ],
    updated_at: "2026-12-01T00:00:00Z",
    created_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  clearAdminApiCache();
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CourseManager opening feedback and fresh fetches", () => {
  it("shows Opening indicator, disables concurrent opens, and fetches fresh course data", async () => {
    const v1 = makeCourse({ version: 1, title: "Market Basics" });
    const v2 = makeCourse({
      id: secondCourseId,
      slug: "risk-mastery",
      title: "Risk Mastery",
      version: 1,
    });

    // Seed cache for course-1 to verify open() bypasses cached entry with { fresh: true }
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ course: v1 }) });
    await adminApi(`course?id=${courseId}`);

    let resolveOpen!: (value: unknown) => void;
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [v1, v2] }),
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOpen = resolve;
          }),
      );

    render(<CourseManager />);

    const editButtons = await screen.findAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]);

    expect(await screen.findByRole("button", { name: "Opening…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Market Basics" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Risk Mastery" })).toBeDisabled();

    // Clicking another row while opening is ignored
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(mockFetch).toHaveBeenCalledTimes(3);

    const freshV1 = makeCourse({ version: 2, title: "Fresh Server Title" });
    resolveOpen({ ok: true, json: async () => ({ course: freshV1 }) });

    expect(await screen.findByDisplayValue("Fresh Server Title")).toBeInTheDocument();
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
  });
});

describe("CourseEditor dirty tracking and tab preservation", () => {
  it("tracks dirty state, hides Details footer on Curriculum tab, and preserves edits across tabs", () => {
    render(
      <CourseEditor
        course={makeCourse()}
        onSaved={vi.fn().mockResolvedValue(undefined)}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();

    const titleInput = screen.getByLabelText("Course title") as HTMLInputElement;
    const slugInput = screen.getByLabelText("URL slug") as HTMLInputElement;
    const audienceInput = screen.getByLabelText("Who this is for") as HTMLInputElement;
    const saleInput = screen.getByLabelText("Sale price (optional, INR)") as HTMLInputElement;

    fireEvent.change(titleInput, { target: { value: "Edited Course Title" } });
    fireEvent.input(slugInput, { target: { value: "edited-course-slug" } });
    fireEvent.input(audienceInput, { target: { value: "Intermediate traders" } });
    fireEvent.input(saleInput, { target: { value: "49.99" } });

    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.queryByText("All changes saved")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Curriculum" }));

    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    expect(screen.queryByText("All changes saved")).not.toBeInTheDocument();

    const detailsForm = document.getElementById("course-details-form");
    expect(detailsForm).toBeInTheDocument();
    expect(detailsForm).toHaveAttribute("hidden");

    fireEvent.click(screen.getByRole("button", { name: "Course details" }));

    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect((screen.getByLabelText("Course title") as HTMLInputElement).value).toBe(
      "Edited Course Title",
    );
    expect((screen.getByLabelText("URL slug") as HTMLInputElement).value).toBe(
      "edited-course-slug",
    );
    expect((screen.getByLabelText("Who this is for") as HTMLInputElement).value).toBe(
      "Intermediate traders",
    );
    expect((screen.getByLabelText("Sale price (optional, INR)") as HTMLInputElement).value).toBe(
      "49.99",
    );
  });
});

describe("CourseEditor 409 STALE_RECORD reload recovery", () => {
  it("recovers from 409 on Details save, confirms when dirty, updates controlled and uncontrolled inputs, and saves with new version", async () => {
    const v1 = makeCourse({
      version: 1,
      title: "Original Title",
      slug: "original-slug",
      price_paise: 10000,
      audience: "Beginners",
    });
    const v2 = makeCourse({
      version: 2,
      title: "Other Admin Title",
      slug: "other-admin-slug",
      price_paise: 49900,
      audience: "Pro traders",
    });
    const v3 = makeCourse({
      version: 3,
      title: "Merged Final Title",
      slug: "other-admin-slug",
      price_paise: 49900,
      audience: "Pro traders",
    });

    mockFetch
      // Initial list
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [v1] }) })
      // Open course v1
      .mockResolvedValueOnce({ ok: true, json: async () => ({ course: v1 }) })
      // Stale Details save -> 409 STALE_RECORD
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          error: "Reload this course before saving.",
          code: "STALE_RECORD",
        }),
      })
      // Reload latest version -> fresh v2
      .mockResolvedValueOnce({ ok: true, json: async () => ({ course: v2 }) })
      // Refresh list after reload
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [v2] }) })
      // Subsequent save with version 2 -> success
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: courseId, message: "Saved" }),
      })
      // Refresh course -> v3
      .mockResolvedValueOnce({ ok: true, json: async () => ({ course: v3 }) })
      // Refresh list -> v3
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [v3] }) });

    render(<CourseManager />);

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await screen.findByDisplayValue("Original Title");

    fireEvent.change(screen.getByLabelText("Course title"), {
      target: { value: "My Local Edit" },
    });
    fireEvent.input(screen.getByLabelText("URL slug"), {
      target: { value: "my-local-slug" },
    });
    fireEvent.change(screen.getByLabelText(/Price \(INR\)/), {
      target: { value: "250" },
    });

    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }).form!);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Reload this course before saving.");
    const reloadBtn = screen.getByRole("button", { name: "Reload latest version" });
    expect(reloadBtn).toBeInTheDocument();

    // Cancel confirm when dirty -> stays on stale alert & keeps edits
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    fireEvent.click(reloadBtn);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect((screen.getByLabelText("Course title") as HTMLInputElement).value).toBe("My Local Edit");

    // Confirm reload -> clears alert/error, loads v2 into both controlled and uncontrolled inputs
    confirmSpy.mockReturnValueOnce(true);
    fireEvent.click(reloadBtn);

    await waitFor(() =>
      expect((screen.getByLabelText("Course title") as HTMLInputElement).value).toBe(
        "Other Admin Title",
      ),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload latest version" })).not.toBeInTheDocument();
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect((screen.getByLabelText("URL slug") as HTMLInputElement).value).toBe("other-admin-slug");
    expect((screen.getByLabelText(/Price \(INR\)/) as HTMLInputElement).value).toBe("499");
    expect((screen.getByLabelText("Who this is for") as HTMLInputElement).value).toBe(
      "Pro traders",
    );

    // Edit again and save -> must send version 2
    fireEvent.change(screen.getByLabelText("Course title"), {
      target: { value: "Merged Final Title" },
    });
    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }).form!);

    await waitFor(() =>
      expect((screen.getByLabelText("Course title") as HTMLInputElement).value).toBe(
        "Merged Final Title",
      ),
    );

    const postCalls = mockFetch.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(postCalls).toHaveLength(2);
    expect(JSON.parse(postCalls[0][1].body).data.version).toBe(1);
    expect(JSON.parse(postCalls[1][1].body).data.version).toBe(2);
    expect(JSON.parse(postCalls[1][1].body).data.title).toBe("Merged Final Title");
  });

  it("renders Reload latest version on 409 STALE_RECORD from visibility and curriculum actions without confirm when clean", async () => {
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const confirmSpy = vi.spyOn(window, "confirm");

    mockFetch
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          error: "This record changed. Reload it before saving.",
          code: "STALE_RECORD",
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          error: "This record changed. Reload it before saving.",
          code: "STALE_RECORD",
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          error: "That slug, code or request already exists.",
        }),
      });

    render(<CourseEditor course={makeCourse()} onSaved={onSaved} onBack={vi.fn()} />);

    // Visibility / Publish action 409
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(
      await screen.findByRole("button", { name: "Reload latest version" }),
    ).toBeInTheDocument();

    // Clean state -> clicking Reload latest version should NOT call window.confirm
    fireEvent.click(screen.getByRole("button", { name: "Reload latest version" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(courseId));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Curriculum action 409
    fireEvent.click(screen.getByRole("button", { name: "Curriculum" }));
    fireEvent.submit(screen.getByRole("button", { name: "Save module" }).form!);
    expect(
      await screen.findByRole("button", { name: "Reload latest version" }),
    ).toBeInTheDocument();

    // Non-STALE_RECORD 409 (e.g. duplicate slug) should NOT show Reload latest version
    fireEvent.click(screen.getByRole("button", { name: "Course details" }));
    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }).form!);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "That slug, code or request already exists.",
      ),
    );
    expect(screen.queryByRole("button", { name: "Reload latest version" })).not.toBeInTheDocument();
  });
});
