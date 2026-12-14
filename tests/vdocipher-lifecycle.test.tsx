and merge feat / bunny - vdocipher - async - video into mainimport { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CourseEditor } from "../frontend/components/admin/course-editor";
import { LessonEditor } from "../frontend/components/admin/lesson-editor";
import { clearAdminApiCache } from "../frontend/lib/admin-api";
import type { AdminCourse, AdminLesson } from "../shared/admin";

vi.mock("server-only", () => ({}));

const mockFetch = vi.fn();

const courseId = "11111111-1111-4111-8111-111111111111";
const moduleId = "22222222-2222-4222-8222-222222222222";
const lessonId = "33333333-3333-4333-8333-333333333333";

function makeCourse(overrides: Partial<AdminCourse> = {}): AdminCourse {
  return {
    id: courseId,
    version: 2,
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
        id: moduleId,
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

describe("VdoCipher deleteVideos helper", () => {
  const originalSecret = process.env.VDOCIPHER_API_SECRET;

  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    mockFetch.mockReset();
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.VDOCIPHER_API_SECRET;
    } else {
      process.env.VDOCIPHER_API_SECRET = originalSecret;
    }
    vi.unstubAllGlobals();
  });

  it("skips VdoCipher when VDOCIPHER_API_SECRET is unset or only demo/empty IDs exist", async () => {
    const envMod = await import("../backend/config/environment");
    const spy = vi.spyOn(envMod, "configuredValue").mockReturnValueOnce("");
    const { deleteVideos } = await import("../backend/admin/video");

    const noSecret = await deleteVideos(["abc12345"]);
    expect(noSecret).toEqual({ deletedCount: 0, failedCount: 0, warning: null });
    expect(mockFetch).not.toHaveBeenCalled();
    spy.mockRestore();

    process.env.VDOCIPHER_API_SECRET = "test-secret";
    const onlyDemo = await deleteVideos(["", "  ", "local-demo-video-1"]);
    expect(onlyDemo).toEqual({ deletedCount: 0, failedCount: 0, warning: null });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("deduplicates IDs and chunks deletes into batches of 100", async () => {
    process.env.VDOCIPHER_API_SECRET = "test-secret";
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    const { deleteVideos } = await import("../backend/admin/video");

    const ids = Array.from({ length: 105 }, (_, i) => `video_${String(i).padStart(4, "0")}`);
    ids.push("video_0001", "local-demo-video-1", "");

    const result = await deleteVideos(ids);
    expect(result).toEqual({ deletedCount: 105, failedCount: 0, warning: null });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const firstCallUrl = String(mockFetch.mock.calls[0]?.[0] ?? "");
    const firstCallInit = mockFetch.mock.calls[0]?.[1] as RequestInit;
    expect(firstCallUrl).toContain("https://dev.vdocipher.com/api/videos?videos=");
    expect(firstCallUrl.split("videos=")[1]?.split(",").length).toBe(100);
    expect(firstCallInit.method).toBe("DELETE");

    const secondCallUrl = String(mockFetch.mock.calls[1]?.[0] ?? "");
    expect(secondCallUrl.split("videos=")[1]?.split(",").length).toBe(5);
  });

  it("returns a non-fatal warning when VdoCipher delete fails", async () => {
    process.env.VDOCIPHER_API_SECRET = "test-secret";
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ message: "Temporary outage" }),
    });
    const { deleteVideos } = await import("../backend/admin/video");

    const result = await deleteVideos(["vid_12345678"]);
    expect(result.deletedCount).toBe(0);
    expect(result.failedCount).toBe(1);
    expect(result.warning).toContain("Temporary outage");
  });
});

describe("LessonEditor mid-upload cancellation and CourseEditor module deletion", () => {
  beforeEach(() => {
    clearAdminApiCache();
    vi.stubGlobal("fetch", mockFetch);
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("deletes existing video first, then aborts in-flight XHR and calls video-delete on cancel", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let xhrSent = false;
    let abortCalled = false;
    class MockXHR {
      upload: { onprogress?: (e: ProgressEvent) => void } = {};
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 0;
      responseText = "";
      open() { }
      send() {
        xhrSent = true;
      }
      abort() {
        abortCalled = true;
        this.onabort?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", MockXHR);

    mockFetch.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/admin/video-upload")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            videoId: "newcandidate1234",
            uploadLink: "https://vdo.s3.amazonaws.com/",
            fields: { key: "k" },
          }),
        };
      }
      if (url.endsWith("/api/admin/video-delete")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ deleted: true, deletedCount: 1, failedCount: 0, warning: null }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const savedLesson: AdminLesson = {
      id: lessonId,
      title: "Saved Lesson",
      position: 0,
      duration_seconds: 120,
      is_preview: false,
      published: true,
      notes: "",
      lesson_assets: {
        provider_video_id: "savedvideo123456",
        provider_status: "ready",
      },
      lesson_resources: [],
    };

    const { container } = render(
      <LessonEditor
        lesson={savedLesson}
        moduleId={moduleId}
        course={makeCourse({
          modules: [{ id: moduleId, title: "Module 1", position: 0, lessons: [savedLesson] }],
        })}
        pending={false}
        run={async () => true}
        open={true}
      />,
    );

    // Switch to Upload video tab and delete existing video first
    fireEvent.click(screen.getByRole("tab", { name: /upload video/i }));
    fireEvent.click(screen.getByRole("button", { name: /delete existing video/i }));
    await waitFor(() => {
      const videoIdInput = screen.getByLabelText(
        /video id \(bunny\.net or vdocipher\)/i,
      ) as HTMLInputElement;
      expect(videoIdInput.value).toBe("");
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const videoFile = new File(["video-bytes"], "lesson.mp4", { type: "video/mp4" });
    fireEvent.change(fileInput, { target: { files: [videoFile] } });

    await waitFor(() => expect(xhrSent).toBe(true), { timeout: 3000 });
    const cancelBtn = await screen.findByRole("button", { name: /cancel upload/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(abortCalled).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        "/api/admin/video-delete",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ videoId: "newcandidate1234" }),
        }),
      );
    });

    const videoIdInput = screen.getByLabelText(
      /video id \(bunny\.net or vdocipher\)/i,
    ) as HTMLInputElement;
    expect(videoIdInput.value).toBe("");
  });

  it("confirms and dispatches module_delete when Delete module is clicked", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "Deleted successfully.", courseId }),
    });

    render(
      <CourseEditor
        course={makeCourse()}
        tab="curriculum"
        onSaved={async () => { }}
        onBack={() => { }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /delete module/i }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        "/api/admin/operations",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            action: "module_delete",
            data: { courseId, moduleId, version: 2 },
          }),
        }),
      );
    });
  });

  it("blocks Save module with a popup when a lesson under the module is unsaved", async () => {
    const { toast } = await import("sonner");
    const toastErrorSpy = vi.spyOn(toast, "error");

    render(
      <CourseEditor
        course={makeCourse()}
        tab="curriculum"
        onSaved={async () => { }}
        onBack={() => { }}
      />,
    );

    const lessonTitleInput = screen.getByLabelText(/lesson title/i) as HTMLInputElement;
    fireEvent.change(lessonTitleInput, { target: { value: "Intro Lesson" } });

    fireEvent.click(screen.getByRole("button", { name: /save module/i }));

    expect(toastErrorSpy).toHaveBeenCalledWith(
      "Please save all lessons in this module first, then save the module.",
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
