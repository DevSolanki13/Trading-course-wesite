import "server-only";
import { requireEnv } from "../config/env";
import { configuredValue } from "../config/environment";
import { AuthError } from "../auth/http";
async function provider(path: string, method = "GET") {
  let r: Response;
  try {
    r = await fetch(`https://dev.vdocipher.com/api/${path}`, {
      method,
      headers: { Authorization: `Apisecret ${requireEnv("VDOCIPHER_API_SECRET")}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new AuthError(503, "The video provider is temporarily unavailable. Retry later.");
  }
  if (!r.ok) {
    let detail = "";
    try {
      const errBody = (await r.json()) as { message?: string; error?: string };
      detail = String(errBody.message || errBody.error || "")
        .trim()
        .slice(0, 140);
    } catch {}
    throw new AuthError(
      r.status >= 400 && r.status < 500 ? 400 : 503,
      detail ? `VdoCipher error: ${detail}` : `VdoCipher returned HTTP ${r.status}. Retry later.`,
    );
  }
  return await r.json();
}
export async function videoStatus(id: string) {
  const d = await provider(`videos/${encodeURIComponent(id)}`);
  const posters = Array.isArray(d.posters)
    ? (d.posters as Array<{ width?: unknown; posterUrl?: unknown }>)
        .filter((p) => typeof p?.posterUrl === "string" && p.posterUrl.startsWith("https://"))
        .sort((a, b) => Number(b.width ?? 0) - Number(a.width ?? 0))
    : [];
  return {
    status: String(d.status ?? "unknown"),
    duration: typeof d.length === "number" ? Math.ceil(d.length) : 0,
    posterUrl: (posters[0]?.posterUrl as string | undefined) ?? null,
  };
}
export async function videoUpload(title: string) {
  const d = await provider(`videos?title=${encodeURIComponent(title)}`, "PUT");
  const p = d.clientPayload as Record<string, string> | undefined;
  let safe = false;
  try {
    const u = new URL(p?.uploadLink ?? "");
    safe =
      u.protocol === "https:" &&
      u.hostname.endsWith(".amazonaws.com") &&
      !u.username &&
      !u.password;
  } catch {}
  if (!safe || typeof d.videoId !== "string" || !p)
    throw new AuthError(503, "The provider did not return a supported upload target.");
  return {
    videoId: d.videoId as string,
    uploadLink: p.uploadLink,
    fields: Object.fromEntries(
      Object.entries(p).filter(([k, v]) => k !== "uploadLink" && typeof v === "string"),
    ),
  };
}

const DEMO_VIDEO_ID = "local-demo-video-1";
const VDOCIPHER_DELETE_BATCH_SIZE = 100;

export async function deleteVideos(videoIds: string[]) {
  const uniqueIds = Array.from(
    new Set(videoIds.map((id) => id.trim()).filter((id) => id.length > 0 && id !== DEMO_VIDEO_ID)),
  );
  if (uniqueIds.length === 0 || !configuredValue("VDOCIPHER_API_SECRET")) {
    return { deletedCount: 0, failedCount: 0, warning: null as string | null };
  }
  let deletedCount = 0;
  let failedCount = 0;
  let lastWarning: string | null = null;
  for (let i = 0; i < uniqueIds.length; i += VDOCIPHER_DELETE_BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + VDOCIPHER_DELETE_BATCH_SIZE);
    try {
      await provider(`videos?videos=${chunk.map(encodeURIComponent).join(",")}`, "DELETE");
      deletedCount += chunk.length;
    } catch (e) {
      failedCount += chunk.length;
      lastWarning =
        e instanceof Error ? e.message : "One or more videos could not be deleted from VdoCipher.";
    }
  }
  return {
    deletedCount,
    failedCount,
    warning: failedCount > 0 ? lastWarning : null,
  };
}
