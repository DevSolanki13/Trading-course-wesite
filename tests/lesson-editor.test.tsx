// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { LessonEditor, LessonList } from "../frontend/components/admin/lesson-editor";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const baseCourse = {
  id: "course-1",
  title: "Test Course",
  slug: "test-course",
  summary: "Summary",
  description: "Description",
  price_inr: 1999,
  status: "draft",
  version: 1,
  modules: [],
} as never;

describe("LessonList & LessonEditor video status", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows Video ready, Video processing, and No video badges on collapsed lesson rows", () => {
    const moduleItem = {
      id: "mod-1",
      title: "Mod 1",
      position: 0,
      lessons: [
        {
          id: "l-1",
          title: "Ready Lesson",
          position: 0,
          duration_seconds: 120,
          is_preview: false,
          published: true,
          lesson_assets: {
            provider_video_id: "vid12345678",
            provider_status: "ready",
            notes: "",
            verified_at: null,
            verified_duration: 120,
          },
          lesson_resources: [],
        },
        {
          id: "l-2",
          title: "Processing Lesson",
          position: 1,
          duration_seconds: 0,
          is_preview: false,
          published: false,
          lesson_assets: {
            provider_video_id: "vid87654321",
            provider_status: "Queued",
            notes: "",
            verified_at: null,
            verified_duration: 0,
          },
          lesson_resources: [],
        },
        {
          id: "l-3",
          title: "Empty Lesson",
          position: 2,
          duration_seconds: 0,
          is_preview: false,
          published: false,
          lesson_assets: null,
          lesson_resources: [],
        },
      ],
    } as never;

    render(
      <LessonList
        course={baseCourse}
        module={moduleItem}
        pending={false}
        run={vi.fn(async () => true)}
        reorder={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText("✓ Video ready")).toBeInTheDocument();
    expect(screen.getByText("Video processing")).toBeInTheDocument();
    expect(screen.getByText("No video")).toBeInTheDocument();
  });

  it("shows persistent Video ready card & green tick when reopening an existing lesson", () => {
    const existingLesson = {
      id: "l-1",
      title: "Saved Lesson",
      position: 0,
      duration_seconds: 95,
      is_preview: false,
      published: false,
      lesson_assets: {
        provider_video_id: "vid12345678",
        provider_status: "ready",
        notes: "",
        verified_at: null,
        verified_duration: 95,
      },
      lesson_resources: [],
    } as never;

    render(
      <LessonEditor
        course={baseCourse}
        moduleId="mod-1"
        lesson={existingLesson}
        open={true}
        pending={false}
        run={vi.fn(async () => true)}
      />,
    );

    // Persistent card is visible immediately above the tabs
    expect(screen.getByText("Video ready in Bunny.net")).toBeInTheDocument();
    expect(screen.getByText(/ID: vid12345678 · 95s · Saved/)).toBeInTheDocument();

    // Upload tab is default so the green tick in the dropzone is also visible
    expect(screen.getByText("Video ready in Bunny.net — ready to save")).toBeInTheDocument();

    // Controlled published checkbox toggles cleanly
    const publishBox = screen.getByLabelText("Publish this lesson") as HTMLInputElement;
    expect(publishBox.checked).toBe(false);
    fireEvent.click(publishBox);
    expect(publishBox.checked).toBe(true);
  });

  it("renders dual-provider upload toggle and allows saving a Queued lesson", () => {
    const queuedLesson = {
      id: "l-queued",
      title: "Queued Lesson",
      position: 0,
      duration_seconds: 0,
      is_preview: false,
      published: true,
      lesson_assets: {
        provider_video_id: "11111111-2222-4333-8444-555555555555",
        provider_status: "Queued",
        notes: "",
        verified_at: null,
        verified_duration: 0,
      },
      lesson_resources: [],
    } as never;

    render(
      <LessonEditor
        course={baseCourse}
        moduleId="mod-1"
        lesson={queuedLesson}
        open={true}
        pending={false}
        run={vi.fn(async () => true)}
      />,
    );

    const bunnyBtn = screen.getByRole("button", { name: "Bunny.net" });
    const vdoBtn = screen.getByRole("button", { name: "VdoCipher" });
    expect(bunnyBtn).toHaveClass("is-active");
    expect(vdoBtn).not.toHaveClass("is-active");

    const saveBtn = screen.getByRole("button", { name: "Save lesson" });
    expect(saveBtn).toBeEnabled();
  });
});
