---
title: "feat: VdoCipher mid-upload cancellation and cascading video cleanup"
date: 2026-12-08
type: feat
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# feat: VdoCipher mid-upload cancellation and cascading video cleanup

## Goal Capsule

- **Objective:** Keep VdoCipher video storage synchronized with the website curriculum so cancelled uploads never leave orphaned incomplete videos behind and deleting a lesson, module, or course automatically removes its unused VdoCipher videos.
- **Means:** Add a server-side bulk VdoCipher deletion helper (`deleteVideos`), a `video-delete` endpoint for mid-upload/processing cancellation, a new `module_delete` operation, and post-commit reference-checked VdoCipher cleanup on `lesson_delete`, `module_delete`, and `course_delete` (KTD1, KTD2, KTD3).
- **Authority:** Product requirements and edge-case rules in `## Product Contract`; technical choices and sequence in `## Planning Contract`; implementation work in `## Implementation Units`.
- **Execution Profile:** Single PR covering backend VdoCipher helper, PostgreSQL migration + handlers, admin UI controls, and unit/integration tests.
- **Stop Conditions:** Stop and escalate if PostgreSQL migration permissions prevent adding `admin_delete_module`, or if VdoCipher `DELETE /api/videos` behavior differs from documented `videos=<comma-separated>` contract.
- **Owner:** Implementer executing `ce-work` after plan approval.

---

## Product Contract

### Summary

When an admin drags and drops a video in the Curriculum editor, VdoCipher allocates a `videoId` before bytes finish uploading and then transcodes the video. Currently, cancelling mid-way leaves an incomplete/queued entry on VdoCipher, and deleting a lesson or course removes database rows without deleting the associated VdoCipher videos (and modules cannot be deleted at all). This plan introduces mid-process cancellation cleanup and cascading VdoCipher deletion across lessons, modules, and courses while protecting shared videos, saved lesson videos, and learner-history constraints.

### Problem Frame

Admins uploading or reorganizing course curricula should not have to log into the VdoCipher dashboard to manually hunt down and delete abandoned uploads or videos from deleted lessons, modules, and courses. At the same time, database integrity (learner watch/order history, optimistic concurrency versions) and shared video IDs must never be broken by premature or overly broad VdoCipher deletions.

### Requirements

**Mid-process cancellation**

- R1. While a video is uploading to S3 (`uploading`) or processing in VdoCipher (`processing`), the lesson editor exposes an explicit **Cancel** control that aborts the in-flight `XMLHttpRequest`, clears the status polling timer, resets upload/processing state, and unlocks saving.
- R2. When an admin cancels mid-process or discards an unsaved draft lesson mid-upload/processing, the frontend requests deletion of the newly created un-saved VdoCipher `videoId` via the backend.
- R3. Cancelling a **replacement** upload on an existing saved lesson must only delete the newly created candidate `videoId` and preserve the lesson's previously saved `videoId` and status.

**Cascading deletion (lesson, module, course)**

- R4. Admins can delete an entire module from the Curriculum tab via a **Delete module** control with confirmation, matching existing lesson and course deletion safeguards.
- R5. Deleting a lesson (`lesson_delete`), module (`module_delete`), or course (`course_delete`) collects all linked `provider_video_id` values before the database deletion and deletes only those IDs from VdoCipher that are no longer referenced by any remaining row in `lesson_assets` after the database transaction succeeds.
- R6. Database deletions that fail due to stale `version` (`409 STALE_RECORD`), missing records (`404`), or learner/order history constraints (`409`) must never trigger VdoCipher video deletion.
- R7. Best-effort VdoCipher cleanup: if VdoCipher returns `404` (already deleted) or is temporarily unavailable during post-delete cleanup, the committed database deletion is not rolled back; cleanup warnings are surfaced/logged cleanly.

**Validation & safety**

- R8. Demo/placeholder IDs (e.g., `local-demo-video-1`), empty IDs, and environments without `VDOCIPHER_API_SECRET` must be skipped safely without calling VdoCipher or failing local tests.

### Success Criteria

- Cancelling a video upload at 30% or during `Queued`/`Processing` stops network activity immediately, unlocks Save, and deletes the abandoned `videoId` on VdoCipher.
- Discarding a new draft lesson mid-upload cleans up its VdoCipher `videoId`.
- Deleting a lesson, module, or course removes its unreferenced videos from VdoCipher (in batches of up to 100), while preserving any video still used by another lesson.
- Attempting to delete a lesson/module/course with learner history returns `409` and leaves VdoCipher untouched.

### Scope Boundaries

**In scope**

- `deleteVideos(videoIds)` helper in `backend/admin/video.ts`
- `POST video-delete` endpoint and post-commit cascade hooks for `lesson_delete`, `module_delete`, and `course_delete` in `backend/handlers/admin.ts`
- `module_delete` schema in `backend/admin/validation.ts` and `admin_delete_module` PostgreSQL RPC migration
- Mid-process cancel button, draft-discard cleanup, and `Delete module` button in `frontend/components/admin/lesson-editor.tsx` and `frontend/components/admin/course-editor.tsx`
- Unit/integration test coverage for all new behaviors and edge cases

**Out of scope / Deferred to Follow-Up Work**

- **Deferred to Follow-Up Work:** Emptying VdoCipher's 7-day Trash automatically (VdoCipher's REST API moves deleted videos to Trash for 7 days; permanent immediate purge is only in VdoCipher's dashboard).
- **Outside this project:** Intercepting sudden browser tab/window closes via `sendBeacon` (only explicit Cancel and draft Discard are handled).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Post-commit VdoCipher deletion after DB transaction:** Always read candidate `provider_video_id` values before DB deletion, execute the atomic PostgreSQL delete (`admin_delete_lesson`, `admin_delete_module`, `admin_delete_course`, or local transaction), and invoke `deleteVideos()` only after DB commit. Calling VdoCipher before DB commit would cause irreversible video loss if the DB delete rejects with `409` (learner history or stale version).
- KTD2. **Reference-counted deletion via `lesson_assets`:** After DB deletion commits, query `lesson_assets` for any remaining rows matching the candidate `provider_video_id` values and subtract them before calling VdoCipher. This guarantees shared/cloned video IDs remain intact.
- KTD3. **Best-effort batching (max 100 IDs per request) with graceful degradation:** VdoCipher's `DELETE /api/videos?videos=...` accepts up to 100 comma-separated IDs. `deleteVideos()` chunks batches of 100, ignores demo/empty IDs and missing `VDOCIPHER_API_SECRET`, and logs/returns non-fatal warnings if VdoCipher fails after DB commit rather than rolling back or masking a successful DB delete.
- KTD4. **Preserve previous `videoId` on replacement upload cancel:** `LessonEditor` tracks `savedVideoIdRef` / `previousVideoIdRef` before starting a new upload so cancelling an upload restores the prior saved `videoId` and `status` and deletes only the aborted upload's `videoId`.

### High-Level Technical Design

```mermaid
sequenceDiagram
    participant Admin as Admin UI (LessonEditor / CourseEditor)
    participant API as Backend (/api/admin)
    participant DB as PostgreSQL
    participant Vdo as VdoCipher API

    Note over Admin,Vdo: Mid-Process Cancellation
    Admin->>Admin: Abort XHR + clear poll timer
    Admin->>API: POST video-delete { videoId: candidateId }
    API->>DB: Verify candidateId not in lesson_assets
    API->>Vdo: DELETE /api/videos?videos=candidateId
    API-->>Admin: { deleted: true } (restore prior saved videoId if any)

    Note over Admin,Vdo: Cascading Delete (Lesson / Module / Course)
    Admin->>API: POST operations { action: lesson_delete | module_delete | course_delete }
    API->>DB: Collect candidate provider_video_ids
    API->>DB: Atomic delete (checks version & learner history)
    alt DB fails (409 / 404)
        API-->>Admin: Error (VdoCipher untouched)
    else DB succeeds
        API->>DB: Filter out IDs still referenced in lesson_assets
        API->>Vdo: DELETE /api/videos?videos=unreferencedIds (chunks of 100)
        API-->>Admin: { message: "Deleted successfully.", ... }
    end
```

### Assumptions

- VdoCipher's `DELETE https://dev.vdocipher.com/api/videos?videos=id1,id2` endpoint returns 2xx when valid IDs are moved to Trash and does not require a separate confirmation call.
- `module_delete` should follow the exact same learner-history protection as `lesson_delete`: block deletion (`409`) if any lesson in the module has rows in `lesson_progress` or `order_watch_ranges`.

---

## Implementation Units

### U1. VdoCipher Bulk Delete Helper & `video-delete` Endpoint

- **Goal:** Provide a safe, batched `deleteVideos(videoIds)` helper and expose `POST video-delete` for cancelling un-saved uploads.
- **Requirements:** R2, R5, R7, R8, KTD2, KTD3
- **Dependencies:** None
- **Files:**
  - `backend/admin/video.ts`
  - `backend/handlers/admin.ts`
- **Approach:**
  1. In `backend/admin/video.ts`, export `deleteVideos(videoIds: string[])` that deduplicates IDs, skips empty strings and `"local-demo-video-1"`, skips calling VdoCipher if `VDOCIPHER_API_SECRET` is unset, chunks IDs into groups of 100, and calls `provider(\`videos?videos=${chunk.map(encodeURIComponent).join(",")}\`, "DELETE")`, catching errors gracefully per chunk and returning `{ deletedCount, failedCount, warning }`.
  2. In `backend/handlers/admin.ts` (both local and PostgreSQL branches), handle `POST action === "video-delete"` with `{ videoId }`, verify no row in `lesson_assets` references `videoId` (returning `409` if still referenced by a saved lesson), and invoke `deleteVideos([input.videoId])`.
- **Patterns to follow:** Existing `provider(...)` and `videoStatus(...)` helpers in `backend/admin/video.ts` and `video-status` validation in `backend/handlers/admin.ts`.
- **Test scenarios:**
  - **Happy path:** `deleteVideos(["id1", "id2"])` sends `DELETE /api/videos?videos=id1,id2` with `Apisecret` header.
  - **Edge cases:** Deduplicates duplicate IDs; skips `"local-demo-video-1"` and `""`; chunks 105 IDs into two requests (100 + 5); returns no-op when `VDOCIPHER_API_SECRET` is missing.
  - **Error paths:** `video-delete` rejects with `409` if `videoId` is still attached to a saved lesson in `lesson_assets`; `deleteVideos` handles VdoCipher `404`/`503` without throwing unhandled rejections.
- **Verification:** `deleteVideos` unit-tested with mocked `fetch`, and `POST video-delete` enforces auth and reference check.

### U2. Module Deletion Schema, PostgreSQL RPC Migration, and Local Handler

- **Goal:** Support `module_delete` end-to-end with optimistic version checks and learner-history guards matching `lesson_delete`.
- **Requirements:** R4, R6, KTD1
- **Dependencies:** U1
- **Files:**
  - `backend/admin/validation.ts`
  - `backend/database/migrations/202612080001_admin_delete_module.sql`
  - `backend/handlers/admin.ts`
- **Approach:**
  1. Add `module_delete: z.object({ courseId: id, moduleId: id, version }).strict()` to `operationSchemas` in `backend/admin/validation.ts`.
  2. Create migration `202612080001_admin_delete_module.sql` defining `admin_delete_module(p_actor uuid, p_session uuid, p_course uuid, p_module uuid, p_version int)` following `admin_delete_lesson`: verify course/version + module ownership, reject with `409` if any lesson in that module has `lesson_progress` or `order_watch_ranges`, delete `lesson_resources`, `lesson_assets`, `lessons`, and `modules`, bump `courses.version`, and write an audit log entry.
  3. Add `"module_delete"` handling to `localAdminOperation` and the PostgreSQL `operations` branch in `backend/handlers/admin.ts`.
- **Patterns to follow:** `admin_delete_lesson` and `admin_delete_course` in `backend/database/migrations/202611010018_*.sql` and `backend/handlers/admin.ts`.
- **Test scenarios:**
  - **Happy path:** Deleting an unused module removes its lessons, assets, resources, and the module itself, returning incremented `version`.
  - **Edge cases:** Deleting an empty module (0 lessons) succeeds cleanly.
  - **Error paths:** Deleting a module with stale `version` or with a lesson that has `lesson_progress` returns `409` and leaves all rows intact.
- **Verification:** Local and PostgreSQL handlers validate `module_delete` and pass unit tests.

### U3. Cascading VdoCipher Cleanup on `lesson_delete`, `module_delete`, and `course_delete`

- **Goal:** Wire post-commit reference-checked VdoCipher deletion into all three delete operations.
- **Requirements:** R5, R6, R7, R8, KTD1, KTD2, KTD3
- **Dependencies:** U1, U2
- **Files:**
  - `backend/handlers/admin.ts`
- **Approach:**
  1. Extract a shared helper `collectCandidateVideoIds(scope, ids)` (for both local SQL and PostgreSQL client) to fetch distinct `provider_video_id`s before executing the delete.
  2. After the DB delete succeeds, call `filterUnreferencedVideoIds(candidateIds)` against `lesson_assets` and pass remaining IDs to `deleteVideos(...)`.
  3. Return `{ message: "Deleted successfully.", ...result }` (optionally attaching `videoCleanupWarning` if VdoCipher returned a non-fatal error so the admin is informed without failing the delete).
- **Patterns to follow:** Existing `course_delete` / `lesson_delete` flow in `backend/handlers/admin.ts` (local and PostgreSQL paths).
- **Test scenarios:**
  - **Happy path:** Deleting a lesson/module/course removes its unique `provider_video_id`(s) from VdoCipher after DB commit.
  - **Edge cases:** Shared `provider_video_id` used by another lesson is NOT sent to `deleteVideos`; deleting a lesson/course with no video ID makes no VdoCipher API call.
  - **Error paths:** If DB delete throws `409`, `deleteVideos` is never called; if `deleteVideos` fails after DB commit, DB delete still returns `200` with a cleanup warning.
- **Verification:** Both local mode and PostgreSQL mode execute reference-checked cleanup strictly post-commit.

### U4. Frontend Mid-Process Cancel & Delete Module UI

- **Goal:** Let admins cancel an in-progress upload/processing cleanly and delete entire modules from the Curriculum tab.
- **Requirements:** R1, R2, R3, R4, KTD4
- **Dependencies:** U1, U2, U3
- **Files:**
  - `frontend/components/admin/lesson-editor.tsx`
  - `frontend/components/admin/course-editor.tsx`
  - `frontend/styles/admin.css`
- **Approach:**
  1. In `lesson-editor.tsx`, store the active `XMLHttpRequest` in `xhrRef`, track the pre-upload `{ videoId, status, duration }` snapshot in `preUploadRef`, and add a `cancelUpload()` handler.
  2. Render a **Cancel upload** / **Cancel processing** button inside `.admin-upload-zone` while `uploading || processing` is `true` (stopping propagation so it doesn't open the file picker), and call `cancelUpload()` inside **Cancel** when discarding a new draft lesson.
  3. `cancelUpload()` aborts `xhrRef.current`, clears `pollTimerRef.current`, restores `preUploadRef.current` (preserving any existing saved lesson video), resets `uploading`/`processing`/`uploadProgress`, and calls `adminApi("video-delete", { videoId: abortedVideoId })` if an un-saved `videoId` was created.
  4. In `course-editor.tsx`, add a red-styled **Delete module** button beside **Save module** in `.admin-module-head` that confirms with the user and calls `run("module_delete", { courseId: course.id, moduleId: m.id, version: course.version })`.
- **Patterns to follow:** `.admin-lesson-delete-btn` styling in `frontend/styles/admin.css` and `lesson_delete` confirmation flow in `lesson-editor.tsx`.
- **Test scenarios:**
  - **Happy path:** Clicking **Cancel** during upload/processing aborts XHR, stops polling, calls `video-delete`, and re-enables Save.
  - **Edge cases:** Cancelling a replacement upload on an existing lesson restores the previous `videoId` and deletes only the aborted `videoId`; discarding a new draft lesson mid-upload calls `video-delete`.
  - **Integration:** Clicking **Delete module** confirms, disables actions while pending, and removes the module from the curriculum list.
- **Verification:** `npm run lint`, `npm run typecheck`, `npm run format:check`, and component tests pass.

### U5. Automated Test Coverage

- **Goal:** Cover `deleteVideos`, `video-delete`, `module_delete`, cascading VdoCipher cleanup, and frontend mid-upload cancellation in Vitest.
- **Requirements:** R1–R8
- **Dependencies:** U1, U2, U3, U4
- **Files:**
  - `tests/vdocipher-lifecycle.test.tsx` (new test file)
- **Approach:** Test backend `deleteVideos` batching/filtering, `localAdminOperation` cascade + reference checks, and `LessonEditor` / `CourseEditor` UI cancel and module-delete flows using mocked `fetch` / `XMLHttpRequest`.
- **Patterns to follow:** Existing Vitest tests in `tests/course-editor-conflict.test.tsx` and `tests/course-thumbnails.test.tsx`.
- **Test scenarios:**
  - All scenarios listed across U1–U4.
- **Verification:** `npm run test:unit` passes all new and existing tests.

---

## Verification Contract

| Check                  | Command                | Scope                                                      | Pass Criteria                     |
| ---------------------- | ---------------------- | ---------------------------------------------------------- | --------------------------------- |
| Lint                   | `npm run lint`         | All workspace files                                        | 0 errors, 0 warnings              |
| Typecheck              | `npm run typecheck`    | All TypeScript files                                       | 0 compiler errors                 |
| Formatting             | `npm run format:check` | All matched files                                          | All files formatted with Prettier |
| Unit & Component Tests | `npm run test:unit`    | All Vitest suites including `vdocipher-lifecycle.test.tsx` | All test files pass               |

---

## Definition of Done

- All 5 implementation units (`U1`–`U5`) are implemented without breaking existing course/lesson editing, `409 STALE_RECORD` conflict recovery, or local demo mode.
- Mid-upload/processing cancellation aborts network transfer, stops polling, restores prior saved video (if any), and deletes the aborted video on VdoCipher.
- Deleting a lesson, module, or course atomically removes DB records (respecting learner-history guards) and deletes only unreferenced VdoCipher videos post-commit.
- `npm run lint`, `npm run typecheck`, `npm run format:check`, and `npm run test:unit` all pass cleanly.
