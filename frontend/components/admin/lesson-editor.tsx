"use client";

import { useEffect, useRef, useState } from "react";
import { CircleNotch, LinkSimple, Plus, UploadSimple } from "@phosphor-icons/react";
import { toast } from "sonner";
import { adminApi, formText } from "../../lib/admin-api";
import type { AdminCourse, AdminLesson, AdminModule } from "../../../shared/admin";

export type Run = (action: string, data: unknown) => Promise<boolean>;

export function LessonList({
  module,
  course,
  pending,
  run,
  reorder,
  onVideoBusyChange,
}: {
  module: AdminModule;
  course: AdminCourse;
  pending: boolean;
  run: Run;
  reorder: (
    kind: "modules" | "lessons",
    ids: string[],
    from: number,
    to: number,
    moduleId?: string,
  ) => Promise<void>;
  onVideoBusyChange?: (busy: boolean) => void;
}) {
  const lessons = [...module.lessons].sort((a, b) => a.position - b.position);
  const [draftIds, setDraftIds] = useState<number[]>(() => (lessons.length === 0 ? [1] : []));
  const addDraft = () => {
    setDraftIds((prev) => [...prev, (prev[prev.length - 1] ?? 0) + 1]);
  };
  const removeDraft = (draftId: number) => {
    setDraftIds((prev) => prev.filter((id) => id !== draftId));
  };
  return (
    <div>
      {lessons.map((l, index) => (
        <div
          key={l.id}
          draggable={!pending}
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData("text/plain", `lesson:${l.id}`);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const [type, id] = e.dataTransfer.getData("text/plain").split(":");
            if (type === "lesson")
              void reorder(
                "lessons",
                lessons.map((x) => x.id),
                lessons.findIndex((x) => x.id === id),
                index,
                module.id,
              );
          }}
        >
          <div className="admin-lesson-row">
            <span>
              {String(index + 1).padStart(2, "0")} · {l.title}
            </span>
            <span className="admin-badge">{l.published ? "Published" : "Draft"}</span>
            <button
              className="text-link"
              disabled={pending}
              onClick={() => {
                if (
                  window.confirm(
                    "Permanently delete this lesson? Learner history prevents deletion.",
                  )
                )
                  void run("lesson_delete", {
                    courseId: course.id,
                    moduleId: module.id,
                    lessonId: l.id,
                    version: course.version,
                  });
              }}
            >
              Delete
            </button>
          </div>
          <LessonEditor
            key={`${l.id}:${course.version}`}
            lesson={l}
            moduleId={module.id}
            course={course}
            pending={pending}
            run={run}
            onVideoBusyChange={onVideoBusyChange}
          />
        </div>
      ))}
      {draftIds.map((draftId) => (
        <LessonEditor
          key={`new:${draftId}:${course.version}`}
          moduleId={module.id}
          course={course}
          pending={pending}
          run={run}
          defaultOpen
          onSaved={() => removeDraft(draftId)}
          onDiscard={() => removeDraft(draftId)}
          onVideoBusyChange={onVideoBusyChange}
        />
      ))}
      <div className="admin-actions" style={{ marginTop: "12px" }}>
        <button
          type="button"
          className="button button-secondary"
          disabled={pending}
          onClick={addDraft}
        >
          <Plus size={15} /> Add lesson
        </button>
      </div>
    </div>
  );
}

export function LessonEditor({
  lesson,
  moduleId,
  course,
  pending,
  run,
  defaultOpen = false,
  onSaved,
  onDiscard,
  onVideoBusyChange,
}: {
  lesson?: AdminLesson;
  moduleId: string;
  course: AdminCourse;
  pending: boolean;
  run: Run;
  defaultOpen?: boolean;
  onSaved?: () => void;
  onDiscard?: () => void;
  onVideoBusyChange?: (busy: boolean) => void;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [videoId, setVideoId] = useState(lesson?.lesson_assets?.provider_video_id ?? "");
  const [duration, setDuration] = useState(lesson?.duration_seconds ?? 0);
  const [status, setStatus] = useState(lesson?.lesson_assets?.provider_status ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [videoMode, setVideoMode] = useState<"upload" | "id">(
    lesson?.lesson_assets?.provider_video_id ? "id" : "upload",
  );
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoIdInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const lockReportedRef = useRef(false);
  const onVideoBusyChangeRef = useRef(onVideoBusyChange);
  const videoPending = uploading || processing;

  useEffect(() => {
    onVideoBusyChangeRef.current = onVideoBusyChange;
  }, [onVideoBusyChange]);

  useEffect(() => {
    if (videoPending !== lockReportedRef.current) {
      lockReportedRef.current = videoPending;
      onVideoBusyChangeRef.current?.(videoPending);
    }
  }, [videoPending]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
      if (lockReportedRef.current) {
        lockReportedRef.current = false;
        onVideoBusyChangeRef.current?.(false);
      }
    };
  }, []);

  function startProcessingPoll(id: string) {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setProcessing(true);

    const poll = async () => {
      try {
        const d = await adminApi<{ status: string; duration: number }>("video-status", {
          videoId: id,
        });
        const normalized = String(d.status || "").toLowerCase();
        setStatus(d.status);
        if (d.duration) setDuration(d.duration);

        if (normalized === "ready") {
          setProcessing(false);
          pollTimerRef.current = null;
          toast.success("Video processed and ready in VdoCipher.");
          return;
        }
        if (normalized.includes("fail") || normalized.includes("error")) {
          setProcessing(false);
          pollTimerRef.current = null;
          setError(`VdoCipher processing failed (${d.status}).`);
          return;
        }
      } catch {
        // Keep polling briefly while VdoCipher indexes the newly uploaded video.
      }
      pollTimerRef.current = window.setTimeout(() => {
        void poll();
      }, 2500);
    };

    pollTimerRef.current = window.setTimeout(() => {
      void poll();
    }, 800);
  }
  const [resources, setResources] = useState(
    lesson?.lesson_resources.map((r) => ({ title: r.title, content: r.content })) ?? [],
  );
  async function check(id = videoId) {
    setBusy(true);
    setError("");
    try {
      const d = await adminApi<{ status: string; duration: number }>("video-status", {
        videoId: id,
      });
      setStatus(d.status);
      if (d.duration) setDuration(d.duration);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Video status unavailable.");
    } finally {
      setBusy(false);
    }
  }
  async function readVideoDuration(file: File): Promise<number> {
    return new Promise((resolve) => {
      if (typeof document === "undefined") return resolve(0);
      const url = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.preload = "metadata";
      const cleanup = () => {
        URL.revokeObjectURL(url);
        video.removeAttribute("src");
        video.load();
      };
      video.onloadedmetadata = () => {
        const secs = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
        cleanup();
        resolve(secs);
      };
      video.onerror = () => {
        cleanup();
        resolve(0);
      };
      video.src = url;
    });
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("video/") || file.size > 5 * 1024 ** 3) {
      setError("Choose a video smaller than 5 GB.");
      return;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setProcessing(false);
    setBusy(true);
    setUploading(true);
    setError("");
    setUploadProgress(0);
    const detectedDuration = await readVideoDuration(file);
    if (detectedDuration > 0) setDuration(detectedDuration);
    try {
      const d = await adminApi<{
        videoId: string;
        uploadLink: string;
        fields: Record<string, string>;
      }>("video-upload", { title: file.name.slice(0, 180) });
      setVideoId(d.videoId);
      const form = new FormData();
      for (const [k, v] of Object.entries(d.fields)) form.append(k, v);
      form.append("success_action_status", "201");
      form.append("file", file);
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", d.uploadLink);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setUploadProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () =>
          xhr.status >= 200 && xhr.status < 300
            ? resolve()
            : reject(
                new Error("Video upload failed. Retry or upload through VdoCipher's dashboard."),
              );
        xhr.onerror = () => reject(new Error("The upload connection failed."));
        xhr.send(form);
      });
      setStatus("Processing");
      setUploading(false);
      startProcessingPoll(d.videoId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      setUploading(false);
    }
  }
  return (
    <details
      className="admin-lesson-editor"
      open={isOpen}
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary>
        <span>{lesson ? "Edit lesson" : "New lesson"}</span>
        {lesson ? (
          <small>{moduleId ? "Curriculum lesson" : "New lesson"}</small>
        ) : (
          onDiscard && (
            <button
              type="button"
              className="text-link"
              onClick={(e) => {
                e.preventDefault();
                onDiscard();
              }}
            >
              Cancel
            </button>
          )
        )}
      </summary>
      <form
        className="admin-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const ok = await run("lesson_save", {
            courseId: course.id,
            version: course.version,
            moduleId,
            id: lesson?.id,
            title: formText(f, "title"),
            duration_seconds: duration,
            videoId,
            notes: formText(f, "notes"),
            is_preview: f.get("preview") === "on",
            published: f.get("published") === "on",
            resources,
          });
          if (ok) {
            toast.success(lesson ? "Lesson updated." : "Lesson saved.");
            setIsOpen(false);
            if (!lesson) onSaved?.();
          } else {
            toast.error("Lesson could not be saved. Please check the fields and try again.");
          }
        }}
      >
        <label>
          Lesson title
          <input name="title" required minLength={2} maxLength={180} defaultValue={lesson?.title} />
        </label>
        <div className="admin-video-section">
          <span className="admin-field-label">Lesson video</span>
          <div className="admin-video-tabs" role="tablist" aria-label="Video input method">
            <button
              type="button"
              role="tab"
              aria-selected={videoMode === "upload"}
              className={videoMode === "upload" ? "is-active" : ""}
              onClick={() => setVideoMode("upload")}
            >
              <UploadSimple size={16} /> Upload video
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={videoMode === "id"}
              className={videoMode === "id" ? "is-active" : ""}
              onClick={() => {
                setVideoMode("id");
                window.setTimeout(() => videoIdInputRef.current?.focus(), 0);
              }}
            >
              <LinkSimple size={16} /> Use video ID
            </button>
          </div>
          {videoMode === "upload" && (
            <div
              className={`admin-upload-zone ${dragging ? "is-dragging" : ""} ${videoPending ? "is-busy" : ""}`}
              role="button"
              tabIndex={videoPending ? -1 : 0}
              aria-label="Drag a video here or browse files to upload to VdoCipher"
              onClick={() => {
                if (!videoPending) fileInputRef.current?.click();
              }}
              onKeyDown={(e) => {
                if (!videoPending && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!videoPending) setDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!videoPending) setDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragging(false);
                if (videoPending) return;
                const droppedFile = e.dataTransfer.files?.[0];
                void upload(droppedFile);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                disabled={videoPending}
                className="sr-only"
                onChange={(e) => {
                  const selectedFile = e.target.files?.[0];
                  void upload(selectedFile);
                  e.target.value = "";
                }}
              />
              {videoPending ? (
                <CircleNotch size={28} className="auth-spinner" />
              ) : (
                <UploadSimple size={28} />
              )}
              <strong>
                {uploading ? (
                  uploadProgress > 0 ? (
                    `Uploading video… ${uploadProgress}%`
                  ) : (
                    "Preparing video upload…"
                  )
                ) : processing ? (
                  `Processing in VdoCipher… (${status || "Queued"})`
                ) : status.toLowerCase() === "ready" && videoId ? (
                  "Video ready in VdoCipher — ready to save"
                ) : (
                  <>
                    Drag a video here, or <span>browse files</span>
                  </>
                )}
              </strong>
              {uploading && (
                <div className="admin-upload-progress" aria-hidden="true">
                  <div
                    className="admin-upload-progress-fill"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}
              {processing && (
                <div className="admin-upload-progress is-indeterminate" aria-hidden="true">
                  <div className="admin-upload-progress-fill" />
                </div>
              )}
              <small>
                {uploading
                  ? "Uploading file to VdoCipher…"
                  : processing
                    ? "Waiting for VdoCipher to finish processing before saving lesson or module."
                    : "Video uploads directly to VdoCipher for DRM & watermarked playback."}
              </small>
            </div>
          )}
        </div>
        <div className="admin-form-grid">
          <label>
            VdoCipher video ID
            <input
              ref={videoIdInputRef}
              value={videoId}
              maxLength={128}
              onChange={(e) => setVideoId(e.target.value.trim())}
            />
          </label>
          <label>
            Verified duration (seconds)
            <input
              type="number"
              min="0"
              max="86400"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="admin-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={busy || !videoId}
            onClick={() => check()}
          >
            Check video status
          </button>
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const d = await adminApi<{ videoId: string; status: string; duration: number }>(
                  "video-test",
                );
                setVideoId(d.videoId);
                setDuration(d.duration);
                setStatus(d.status);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Test video unavailable.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Use configured test video
          </button>
        </div>
        {busy && (
          <p role="status">
            {uploadProgress ? `Uploading: ${uploadProgress}%` : "Checking video…"}
          </p>
        )}
        {status && (
          <p className="admin-help">
            Provider: {status} · {duration} seconds. A lesson can publish only after the provider
            confirms it is ready.
          </p>
        )}
        {error && (
          <p role="alert" className="auth-error">
            {error}
          </p>
        )}
        <label>
          Lesson notes
          <textarea
            name="notes"
            maxLength={6000}
            rows={5}
            defaultValue={lesson?.lesson_assets?.notes}
          />
        </label>
        {resources.map((r, i) => (
          <div className="admin-resource" key={i}>
            <label>
              Worksheet title
              <input
                value={r.title}
                maxLength={150}
                onChange={(e) =>
                  setResources((a) =>
                    a.map((x, n) => (n === i ? { ...x, title: e.target.value } : x)),
                  )
                }
              />
            </label>
            <label>
              Worksheet text
              <textarea
                value={r.content}
                maxLength={2000}
                rows={3}
                onChange={(e) =>
                  setResources((a) =>
                    a.map((x, n) => (n === i ? { ...x, content: e.target.value } : x)),
                  )
                }
              />
            </label>
            <button
              type="button"
              className="text-link"
              onClick={() => setResources((a) => a.filter((_, n) => n !== i))}
            >
              Remove worksheet
            </button>
          </div>
        ))}
        {resources.length < 3 && (
          <button
            type="button"
            className="text-link"
            onClick={() => setResources((a) => [...a, { title: "", content: "" }])}
          >
            Add text worksheet
          </button>
        )}
        <div className="admin-actions">
          <label className="admin-checkbox">
            <input type="checkbox" name="preview" defaultChecked={lesson?.is_preview} /> Free public
            preview
          </label>
          <label className="admin-checkbox">
            <input type="checkbox" name="published" defaultChecked={lesson?.published} /> Publish
            this lesson
          </label>
        </div>
        <p className="admin-help">
          Published previews are playable without a purchase. Existing consumed video versions
          cannot be replaced; add a new lesson instead. Unpublish a course before removing its final
          published lesson.
        </p>
        <button className="button button-primary" disabled={pending || busy || videoPending}>
          {uploading
            ? `Uploading video (${uploadProgress}%)…`
            : processing
              ? "Processing in VdoCipher…"
              : "Save lesson"}
        </button>
      </form>
    </details>
  );
}
