"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CircleNotch, LinkSimple, Plus, UploadSimple } from "@phosphor-icons/react";
import { toast } from "sonner";
import { adminApi, formText } from "../../lib/admin-api";
import type { AdminCourse, AdminLesson, AdminModule } from "../../../shared/admin";

export type Run = (action: string, data: unknown) => Promise<boolean>;

export type LessonPreviewState = {
  open: boolean;
  videoId: string;
  frameUrl: string;
};

export type LessonSaveHandler = () => boolean;

export function LessonList({
  module,
  course,
  pending,
  run,
  reorder,
  onVideoBusyChange,
  onLessonPreviewChange,
  onRegisterLessonSave,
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
  onLessonPreviewChange?: (lessonKey: string, state: LessonPreviewState) => void;
  onRegisterLessonSave?: (
    moduleId: string,
    lessonKey: string,
    handler: LessonSaveHandler | null,
  ) => void;
}) {
  const lessons = [...module.lessons].sort((a, b) => a.position - b.position);
  const [openLessonIds, setOpenLessonIds] = useState<Record<string, boolean>>({});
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
            <span className="admin-lesson-title">
              {String(index + 1).padStart(2, "0")} · {l.title}
            </span>
            <div className="admin-lesson-row-actions">
              {l.lesson_assets?.provider_video_id ? (
                (l.lesson_assets.provider_status ?? "").toLowerCase() === "ready" ? (
                  <span className="admin-badge admin-badge-ready">✓ Video ready</span>
                ) : (
                  <span className="admin-badge">Video processing</span>
                )
              ) : (
                <span className="admin-badge admin-badge-muted">No video</span>
              )}
              <span className="admin-badge">{l.published ? "Published" : "Draft"}</span>
              <button
                type="button"
                className="button button-secondary admin-lesson-edit-btn"
                onClick={() =>
                  setOpenLessonIds((prev) => ({
                    ...prev,
                    [l.id]: !prev[l.id],
                  }))
                }
              >
                {openLessonIds[l.id] ? "Close" : "Edit lesson"}
              </button>
              <button
                type="button"
                className="button button-secondary admin-lesson-edit-btn admin-lesson-delete-btn"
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
          </div>
          <LessonEditor
            key={`${l.id}:${course.version}`}
            lesson={l}
            moduleId={module.id}
            course={course}
            pending={pending}
            run={run}
            open={Boolean(openLessonIds[l.id])}
            onSaved={() => setOpenLessonIds((prev) => ({ ...prev, [l.id]: false }))}
            onVideoBusyChange={onVideoBusyChange}
            onLessonPreviewChange={onLessonPreviewChange}
            onRegisterLessonSave={onRegisterLessonSave}
          />
        </div>
      ))}
      {draftIds.map((draftId) => (
        <LessonEditor
          key={`new:${draftId}`}
          moduleId={module.id}
          course={course}
          pending={pending}
          run={run}
          defaultOpen
          onSaved={() => removeDraft(draftId)}
          onDiscard={() => removeDraft(draftId)}
          onVideoBusyChange={onVideoBusyChange}
          onLessonPreviewChange={onLessonPreviewChange}
          onRegisterLessonSave={onRegisterLessonSave}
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
  open,
  defaultOpen = false,
  onSaved,
  onDiscard,
  onVideoBusyChange,
  onLessonPreviewChange,
  onRegisterLessonSave,
}: {
  lesson?: AdminLesson;
  moduleId: string;
  course: AdminCourse;
  pending: boolean;
  run: Run;
  open?: boolean;
  defaultOpen?: boolean;
  onSaved?: () => void;
  onDiscard?: () => void;
  onVideoBusyChange?: (busy: boolean) => void;
  onLessonPreviewChange?: (lessonKey: string, state: LessonPreviewState) => void;
  onRegisterLessonSave?: (
    moduleId: string,
    lessonKey: string,
    handler: LessonSaveHandler | null,
  ) => void;
}) {
  const editorKey = useId();
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const isOpen = open ?? localOpen;
  const [videoId, setVideoId] = useState(lesson?.lesson_assets?.provider_video_id ?? "");
  const [frameUrl, setFrameUrl] = useState("");
  const [duration, setDuration] = useState(lesson?.duration_seconds ?? 0);
  const [status, setStatus] = useState(lesson?.lesson_assets?.provider_status ?? "");
  const [published, setPublished] = useState(Boolean(lesson?.published));
  const publishedTouchedRef = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [processingSeconds, setProcessingSeconds] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [videoMode, setVideoMode] = useState<"upload" | "id">("upload");
  const [provider, setProvider] = useState<"bunny" | "vdocipher">("bunny");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoIdInputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const uploadCancelledRef = useRef(false);
  const activeCandidateIdRef = useRef("");
  const preUploadRef = useRef({
    videoId: lesson?.lesson_assets?.provider_video_id ?? "",
    status: lesson?.lesson_assets?.provider_status ?? "",
    duration: lesson?.duration_seconds ?? 0,
  });
  const lockReportedRef = useRef(false);
  const onVideoBusyChangeRef = useRef(onVideoBusyChange);
  const onLessonPreviewChangeRef = useRef(onLessonPreviewChange);
  const onRegisterLessonSaveRef = useRef(onRegisterLessonSave);
  const hasUnsavedChangesRef = useRef<() => boolean>(() => false);
  const videoPending = uploading;

  useEffect(() => {
    onVideoBusyChangeRef.current = onVideoBusyChange;
  }, [onVideoBusyChange]);

  useEffect(() => {
    onLessonPreviewChangeRef.current = onLessonPreviewChange;
  }, [onLessonPreviewChange]);

  // Keep local state in sync if the lesson prop refreshes from the server
  const savedVideoId = lesson?.lesson_assets?.provider_video_id ?? "";
  const savedVideoStatus = lesson?.lesson_assets?.provider_status ?? "";
  const savedDuration = lesson?.duration_seconds ?? 0;
  const savedPublished = Boolean(lesson?.published);
  const savedKey = lesson
    ? `${lesson.id}:${savedVideoId}:${savedVideoStatus}:${savedDuration}:${savedPublished}`
    : "";
  const [prevSavedKey, setPrevSavedKey] = useState(savedKey);
  if (lesson && savedKey !== prevSavedKey) {
    setPrevSavedKey(savedKey);
    setVideoId(savedVideoId);
    setStatus(savedVideoStatus);
    setDuration(savedDuration);
    setPublished(savedPublished);
  }
  useEffect(() => {
    if (!lesson) return;
    preUploadRef.current = {
      videoId: savedVideoId,
      status: savedVideoStatus,
      duration: savedDuration,
    };
  }, [lesson, savedVideoId, savedVideoStatus, savedDuration]);

  // Auto-check "Publish this lesson" for a brand-new lesson once its video is ready
  useEffect(() => {
    if (!lesson && status.toLowerCase() === "ready" && videoId && !publishedTouchedRef.current) {
      setPublished(true);
    }
  }, [lesson, status, videoId]);

  const hasUnsavedVideo = Boolean(videoId && videoId !== savedVideoId);

  useEffect(() => {
    if (!hasUnsavedVideo && !videoPending) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedVideo, videoPending]);

  useEffect(() => {
    onRegisterLessonSaveRef.current = onRegisterLessonSave;
  }, [onRegisterLessonSave]);

  useEffect(() => {
    if (isOpen) {
      onRegisterLessonSaveRef.current?.(moduleId, editorKey, () => hasUnsavedChangesRef.current());
    } else {
      onRegisterLessonSaveRef.current?.(moduleId, editorKey, null);
    }
    return () => {
      onRegisterLessonSaveRef.current?.(moduleId, editorKey, null);
    };
  }, [moduleId, editorKey, isOpen]);

  useEffect(() => {
    onLessonPreviewChangeRef.current?.(editorKey, { open: isOpen, videoId, frameUrl });
  }, [editorKey, isOpen, videoId, frameUrl]);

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
      onLessonPreviewChangeRef.current?.(editorKey, { open: false, videoId: "", frameUrl: "" });
    };
  }, [editorKey]);

  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(() => {
      setProcessingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [processing]);

  function startProcessingPoll(id: string) {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setProcessingSeconds(0);
    setProcessing(true);

    const poll = async () => {
      try {
        const d = await adminApi<{ status: string; duration: number; posterUrl?: string | null }>(
          "video-status",
          {
            videoId: id,
          },
        );
        const normalized = String(d.status || "").toLowerCase();
        setStatus(d.status);
        if (d.duration) setDuration(d.duration);
        if (d.posterUrl) setFrameUrl(d.posterUrl);

        if (normalized === "ready") {
          setProcessing(false);
          pollTimerRef.current = null;
          toast.success("Video processed and ready in Bunny.net.");
          return;
        }
        if (normalized.includes("fail") || normalized.includes("error")) {
          setProcessing(false);
          pollTimerRef.current = null;
          setError(`Bunny.net processing failed (${d.status}).`);
          return;
        }
      } catch {
        // Keep polling briefly while Bunny.net indexes the newly uploaded video.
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
      const d = await adminApi<{ status: string; duration: number; posterUrl?: string | null }>(
        "video-status",
        {
          videoId: id,
        },
      );
      const normalized = String(d.status || "").toLowerCase();
      setStatus(d.status);
      if (d.duration) setDuration(d.duration);
      if (d.posterUrl) setFrameUrl(d.posterUrl);

      if (normalized === "ready") {
        if (pollTimerRef.current !== null) {
          window.clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setProcessing(false);
        toast.success("Video uploaded and ready in Bunny.net.");
      } else if (normalized.includes("fail") || normalized.includes("error")) {
        if (pollTimerRef.current !== null) {
          window.clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setProcessing(false);
        const msg = `Bunny.net processing failed (${d.status}).`;
        setError(msg);
        toast.error(msg);
      } else {
        toast.info(`Video status: ${d.status || "Queued"} — still processing in Bunny.net.`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Video status unavailable.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }
  async function readVideoMeta(
    file: File,
  ): Promise<{ duration: number; frameDataUrl: string | null }> {
    return new Promise((resolve) => {
      if (typeof document === "undefined") return resolve({ duration: 0, frameDataUrl: null });
      const url = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.preload = "metadata";
      video.muted = true;
      video.playsInline = true;
      let settled = false;
      let durationSecs = 0;
      const cleanup = () => {
        URL.revokeObjectURL(url);
        video.removeAttribute("src");
        video.load();
      };
      const finish = (frameDataUrl: string | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(fallbackTimer);
        cleanup();
        resolve({ duration: durationSecs, frameDataUrl });
      };
      const fallbackTimer = window.setTimeout(() => finish(null), 1500);
      video.onloadedmetadata = () => {
        durationSecs = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
        if (!Number.isFinite(video.duration) || video.duration <= 0) {
          finish(null);
          return;
        }
        try {
          video.currentTime = Math.min(1, video.duration / 2);
        } catch {
          finish(null);
        }
      };
      video.onseeked = () => {
        try {
          const width = Math.min(640, video.videoWidth || 640);
          const height =
            video.videoWidth && video.videoHeight
              ? Math.round((width / video.videoWidth) * video.videoHeight)
              : 360;
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(video, 0, 0, width, height);
            const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
            finish(dataUrl);
            return;
          }
        } catch {}
        finish(null);
      };
      video.onerror = () => finish(null);
      video.src = url;
    });
  }
  async function cancelUpload(showToast = true) {
    uploadCancelledRef.current = true;
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const abortedVideoId = activeCandidateIdRef.current;
    activeCandidateIdRef.current = "";
    setUploading(false);
    setProcessing(false);
    setProcessingSeconds(0);
    setUploadProgress(0);
    setBusy(false);
    setError("");
    setVideoId(preUploadRef.current.videoId);
    setStatus(preUploadRef.current.status);
    setDuration(preUploadRef.current.duration);
    if (abortedVideoId && abortedVideoId !== preUploadRef.current.videoId) {
      try {
        await adminApi("video-delete", { videoId: abortedVideoId });
      } catch {}
    }
    if (showToast) toast.info("Video upload cancelled.");
  }

  const hasExistingVideo = !videoPending && Boolean(videoId);

  async function deleteExistingVideo() {
    if (!videoId) return;
    if (
      !window.confirm(
        "Delete the existing video from this lesson and Bunny.net? You can upload a new video afterwards.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    const targetVideoId = videoId;
    try {
      if (lesson && lesson.lesson_assets?.provider_video_id === targetVideoId) {
        const form = formRef.current;
        const f = form ? new FormData(form) : null;
        const lessonTitle = f ? formText(f, "title") : lesson.title;
        const lessonNotes = f ? formText(f, "notes") : "";
        const ok = await run("lesson_save", {
          courseId: course.id,
          version: course.version,
          moduleId,
          id: lesson.id,
          title: lessonTitle || lesson.title,
          duration_seconds: 0,
          videoId: "",
          notes: lessonNotes,
          is_preview: f ? f.get("preview") === "on" : lesson.is_preview,
          published,
          resources,
        });
        if (!ok) return;
      }
      try {
        await adminApi("video-delete", { videoId: targetVideoId });
      } catch {
        // Ignore if shared by another lesson or already deleted on Bunny.net.
      }
      activeCandidateIdRef.current = "";
      preUploadRef.current = { videoId: "", status: "", duration: 0 };
      setVideoId("");
      setStatus("");
      setDuration(0);
      setFrameUrl("");
      toast.success("Existing video deleted. You can now upload a new video.");
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    if (videoId) {
      const msg = "Delete the existing video first before uploading a new one.";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (!file.type.startsWith("video/") || file.size > 5 * 1024 ** 3) {
      setError("Choose a video smaller than 5 GB.");
      return;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    preUploadRef.current = { videoId, status, duration };
    uploadCancelledRef.current = false;
    activeCandidateIdRef.current = "";
    setProcessing(false);
    setProcessingSeconds(0);
    setBusy(true);
    setUploading(true);
    setStatus("");
    setError("");
    setUploadProgress(0);
    const meta = await readVideoMeta(file);
    if (uploadCancelledRef.current) return;
    if (meta.duration > 0) setDuration(meta.duration);
    if (meta.frameDataUrl) setFrameUrl(meta.frameDataUrl);
    try {
      const d = await adminApi<{
        provider?: "bunny" | "vdocipher";
        videoId: string;
        uploadLink: string;
        fields?: Record<string, string>;
        libraryId?: string;
        expirationTime?: number;
        signature?: string;
      }>("video-upload", { title: file.name.slice(0, 180), provider });
      if (uploadCancelledRef.current) {
        void adminApi("video-delete", { videoId: d.videoId }).catch(() => {});
        return;
      }
      activeCandidateIdRef.current = d.videoId;
      setVideoId(d.videoId);
      if (d.provider === "bunny" && d.libraryId && d.signature && d.expirationTime) {
        const encodeMeta = (value: string) => {
          const bytes = new TextEncoder().encode(value);
          let bin = "";
          for (let idx = 0; idx < bytes.length; idx += 1) {
            bin += String.fromCharCode(bytes[idx]);
          }
          return btoa(bin);
        };
        const tusHeaders = {
          "Tus-Resumable": "1.0.0",
          AuthorizationSignature: d.signature,
          AuthorizationExpire: String(d.expirationTime),
          VideoId: d.videoId,
          LibraryId: d.libraryId,
        };
        const uploadUrl = await new Promise<string>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhrRef.current = xhr;
          xhr.open("POST", d.uploadLink);
          for (const [k, v] of Object.entries(tusHeaders)) xhr.setRequestHeader(k, v);
          xhr.setRequestHeader("Upload-Length", String(file.size));
          xhr.setRequestHeader(
            "Upload-Metadata",
            `title ${encodeMeta(file.name.slice(0, 180))},filetype ${encodeMeta(file.type || "video/mp4")}`,
          );
          xhr.onload = () => {
            xhrRef.current = null;
            if (xhr.status >= 200 && xhr.status < 300) {
              const loc = xhr.getResponseHeader("Location")?.trim();
              try {
                resolve(loc ? new URL(loc, d.uploadLink).toString() : d.uploadLink);
              } catch {
                resolve(d.uploadLink);
              }
              return;
            }
            reject(new Error(`Bunny upload init failed (${xhr.status}).`));
          };
          xhr.onerror = () => {
            xhrRef.current = null;
            reject(new Error("The upload connection failed."));
          };
          xhr.onabort = () => {
            xhrRef.current = null;
            reject(new DOMException("Upload cancelled", "AbortError"));
          };
          xhr.send();
        });
        const chunkSize = 32 * 1024 * 1024;
        let offset = 0;
        while (offset < file.size) {
          if (uploadCancelledRef.current) {
            throw new DOMException("Upload cancelled", "AbortError");
          }
          const end = Math.min(offset + chunkSize, file.size);
          const chunk = file.slice(offset, end);
          const baseOffset = offset;
          offset = await new Promise<number>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhrRef.current = xhr;
            xhr.open("PATCH", uploadUrl);
            for (const [k, v] of Object.entries(tusHeaders)) xhr.setRequestHeader(k, v);
            xhr.setRequestHeader("Upload-Offset", String(baseOffset));
            xhr.setRequestHeader("Content-Type", "application/offset+octet-stream");
            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable && file.size > 0) {
                setUploadProgress(
                  Math.min(100, Math.round(((baseOffset + e.loaded) / file.size) * 100)),
                );
              }
            };
            xhr.onload = () => {
              xhrRef.current = null;
              if (xhr.status >= 200 && xhr.status < 300) {
                const nextOffset = Number(xhr.getResponseHeader("Upload-Offset"));
                resolve(Number.isFinite(nextOffset) && nextOffset > baseOffset ? nextOffset : end);
                return;
              }
              reject(new Error(`Bunny video upload failed (${xhr.status}).`));
            };
            xhr.onerror = () => {
              xhrRef.current = null;
              reject(new Error("The upload connection failed."));
            };
            xhr.onabort = () => {
              xhrRef.current = null;
              reject(new DOMException("Upload cancelled", "AbortError"));
            };
            xhr.send(chunk);
          });
        }
      } else {
        const fields = d.fields ?? {};
        const form = new FormData();
        for (const [k, v] of Object.entries(fields)) form.append(k, v);
        if (!("success_action_status" in fields)) form.append("success_action_status", "201");
        if (!("success_action_redirect" in fields)) form.append("success_action_redirect", "");
        form.append("file", file);
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhrRef.current = xhr;
          xhr.open("POST", d.uploadLink);
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) setUploadProgress(Math.round((e.loaded / e.total) * 100));
          };
          xhr.onload = () => {
            xhrRef.current = null;
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
              return;
            }
            const s3Match = xhr.responseText.match(/<Message>([^<]+)<\/Message>/i);
            const detail = s3Match?.[1]?.trim();
            reject(
              new Error(
                detail
                  ? `Video upload failed (${xhr.status}: ${detail}).`
                  : `Video upload failed (${xhr.status}). Retry or upload through Bunny.net's dashboard.`,
              ),
            );
          };
          xhr.onerror = () => {
            xhrRef.current = null;
            reject(new Error("The upload connection failed."));
          };
          xhr.onabort = () => {
            xhrRef.current = null;
            reject(new DOMException("Upload cancelled", "AbortError"));
          };
          xhr.send(form);
        });
      }
      if (uploadCancelledRef.current) return;
      setStatus("Queued");
      setUploading(false);
      toast.success(
        "Upload complete! You can save and publish now — it will go live automatically once processing finishes.",
      );
      startProcessingPoll(d.videoId);
    } catch (e) {
      if (uploadCancelledRef.current || (e instanceof DOMException && e.name === "AbortError")) {
        return;
      }
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      setUploading(false);
    }
  }
  useEffect(() => {
    hasUnsavedChangesRef.current = () => {
      if (!isOpen) return false;
      if (lesson) return true;
      const form = formRef.current;
      if (!form) return false;
      const f = new FormData(form);
      return Boolean(
        formText(f, "title") || formText(f, "notes") || videoId || resources.length > 0,
      );
    };
  });

  if (lesson && !isOpen) {
    return null;
  }

  const formContent = (
    <form
      ref={formRef}
      className="admin-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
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
          published,
          resources,
        });
        if (ok) {
          toast.success(lesson ? "Lesson updated." : "Lesson saved.");
          setLocalOpen(false);
          onSaved?.();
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
        {hasExistingVideo && (
          <div
            className={`admin-video-attached-card${
              status.toLowerCase() === "ready" ? " is-ready" : ""
            }`}
            role="status"
          >
            <div className="admin-video-attached-info">
              {status.toLowerCase() === "ready" ? (
                <svg
                  className="admin-upload-tick"
                  viewBox="0 0 36 36"
                  width="26"
                  height="26"
                  aria-hidden="true"
                >
                  <circle className="admin-upload-tick-circle" cx="18" cy="18" r="16" fill="none" />
                  <path
                    className="admin-upload-tick-check"
                    fill="none"
                    d="M11 18.5l4.8 4.8L25 13.5"
                  />
                </svg>
              ) : (
                <CircleNotch size={22} />
              )}
              <div>
                <strong>
                  {status.toLowerCase() === "ready"
                    ? "Video ready in Bunny.net"
                    : `Video attached (${status || "Pending verification"})`}
                </strong>
                <small>
                  ID: {videoId}
                  {duration > 0 ? ` · ${Math.round(duration)}s` : ""}
                  {hasUnsavedVideo ? " · Unsaved — click Save lesson below" : " · Saved"}
                </small>
              </div>
            </div>
          </div>
        )}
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
          <>
            <div className="admin-provider-toggle" role="group" aria-label="Video upload provider">
              <span className="admin-provider-label">Upload provider:</span>
              <button
                type="button"
                className={provider === "bunny" ? "is-active" : ""}
                disabled={uploading || hasExistingVideo}
                onClick={() => setProvider("bunny")}
              >
                Bunny.net
              </button>
              <button
                type="button"
                className={provider === "vdocipher" ? "is-active" : ""}
                disabled={uploading || hasExistingVideo}
                onClick={() => setProvider("vdocipher")}
              >
                VdoCipher
              </button>
            </div>
            <div
              className={`admin-upload-zone ${dragging ? "is-dragging" : ""} ${videoPending ? "is-busy" : ""}`}
              role="button"
              tabIndex={videoPending || hasExistingVideo ? -1 : 0}
              aria-label="Drag a video here or browse files to upload to Bunny.net"
              onClick={() => {
                if (!videoPending && !hasExistingVideo) fileInputRef.current?.click();
              }}
              onKeyDown={(e) => {
                if (!videoPending && !hasExistingVideo && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!videoPending && !hasExistingVideo) setDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!videoPending && !hasExistingVideo) setDragging(true);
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
                if (hasExistingVideo) {
                  toast.error("Delete the existing video first before uploading a new one.");
                  return;
                }
                const droppedFile = e.dataTransfer.files?.[0];
                void upload(droppedFile);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                disabled={videoPending || hasExistingVideo}
                className="sr-only"
                onChange={(e) => {
                  const selectedFile = e.target.files?.[0];
                  void upload(selectedFile);
                  e.target.value = "";
                }}
              />
              {uploading ? (
                <CircleNotch size={28} className="auth-spinner" />
              ) : status.toLowerCase() === "ready" && videoId ? (
                <svg
                  className="admin-upload-tick"
                  viewBox="0 0 36 36"
                  width="36"
                  height="36"
                  aria-hidden="true"
                >
                  <circle className="admin-upload-tick-circle" cx="18" cy="18" r="16" fill="none" />
                  <path
                    className="admin-upload-tick-check"
                    fill="none"
                    d="M11 18.5l4.8 4.8L25 13.5"
                  />
                </svg>
              ) : (
                <UploadSimple size={28} />
              )}
              <strong>
                {uploading ? (
                  uploadProgress > 0 ? (
                    `Step 1/2: Uploading file… ${uploadProgress}%`
                  ) : (
                    "Step 1/2: Preparing video upload…"
                  )
                ) : processing ? (
                  `Step 2/2: Processing in Bunny.net… (${status || "Queued"})`
                ) : status.toLowerCase() === "ready" && videoId ? (
                  "Video ready in Bunny.net — ready to save"
                ) : hasExistingVideo ? (
                  "Video attached to this lesson"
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
              {(uploading || processing) && (
                <button
                  type="button"
                  className="button button-secondary admin-upload-cancel-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    void cancelUpload();
                  }}
                >
                  {uploading ? "Cancel upload" : "Cancel processing"}
                </button>
              )}
              {hasExistingVideo && (
                <button
                  type="button"
                  className="button button-secondary admin-upload-cancel-btn"
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteExistingVideo();
                  }}
                >
                  Delete existing video
                </button>
              )}
              <small>
                {uploading
                  ? `Uploading file to ${provider === "bunny" ? "Bunny.net" : "VdoCipher"} storage. You can save immediately once upload hits 100%.`
                  : processing
                    ? `Live status: ${status || "Queued"} · ${processingSeconds}s elapsed — you can save & publish now; it goes live automatically once ready.`
                    : hasExistingVideo
                      ? "Only 1 video per lesson. Delete the existing video first to upload a new one."
                      : `Video uploads directly to ${provider === "bunny" ? "Bunny.net" : "VdoCipher"} for protected adaptive streaming.`}
              </small>
            </div>
          </>
        )}
      </div>
      <div className="admin-form-grid">
        <label>
          Video ID (Bunny.net or VdoCipher)
          <input
            ref={videoIdInputRef}
            value={videoId}
            maxLength={128}
            onChange={(e) => {
              setVideoId(e.target.value.trim());
              setFrameUrl("");
            }}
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
        <p role="status">{uploadProgress ? `Uploading: ${uploadProgress}%` : "Checking video…"}</p>
      )}
      {status && (
        <p className="admin-help">
          Status: {status} · {duration} seconds.{" "}
          {status.toLowerCase() === "ready"
            ? "Video is ready for students."
            : "You can save and publish this lesson now — it stays hidden from students and goes live automatically once processing finishes."}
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
          <input
            type="checkbox"
            name="published"
            checked={published}
            onChange={(e) => {
              publishedTouchedRef.current = true;
              setPublished(e.target.checked);
            }}
          />{" "}
          Publish this lesson
        </label>
      </div>
      <p className="admin-help">
        Published previews are playable without a purchase. Existing consumed video versions cannot
        be replaced; add a new lesson instead. Unpublish a course before removing its final
        published lesson.
      </p>
      <button className="button button-primary" disabled={pending || busy || uploading}>
        {uploading
          ? `Uploading video (${uploadProgress}%)…`
          : processing
            ? `Save lesson (${status || "Processing"} in background)`
            : "Save lesson"}
      </button>
    </form>
  );

  if (lesson) {
    return <div className="admin-lesson-editor">{formContent}</div>;
  }

  return (
    <details
      className="admin-lesson-editor"
      open={isOpen}
      onToggle={(e) => setLocalOpen(e.currentTarget.open)}
    >
      <summary>
        <span>New lesson</span>
        {onDiscard && (
          <button
            type="button"
            className="text-link"
            onClick={(e) => {
              e.preventDefault();
              if (videoPending || activeCandidateIdRef.current) {
                void cancelUpload(false);
              }
              onDiscard();
            }}
          >
            Cancel
          </button>
        )}
      </summary>
      {formContent}
    </details>
  );
}
