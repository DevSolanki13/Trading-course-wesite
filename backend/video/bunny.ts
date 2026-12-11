import "server-only";
import { createHash } from "node:crypto";
import { requireEnv } from "../config/env";
import { configuredValue, type Environment } from "../config/environment";
import { AuthError } from "../auth/http";

const BUNNY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isBunnyVideoId(videoId: string): boolean {
  return BUNNY_UUID_RE.test(videoId.trim());
}

export function bunnyConfigured(env: Environment = process.env): boolean {
  return configuredValue(env.BUNNY_STREAM_LIBRARY_ID) && configuredValue(env.BUNNY_STREAM_API_KEY);
}

async function bunnyRequest(path: string, init: RequestInit = {}) {
  const libraryId = requireEnv("BUNNY_STREAM_LIBRARY_ID").trim();
  const apiKey = requireEnv("BUNNY_STREAM_API_KEY").trim();
  let response: Response;
  try {
    response = await fetch(
      `https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/${path}`,
      {
        ...init,
        headers: {
          AccessKey: apiKey,
          Accept: "application/json",
          ...(init.headers ?? {}),
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
  } catch {
    throw new AuthError(503, "Bunny Stream is temporarily unavailable. Retry later.");
  }
  if (!response.ok) {
    let detail = "";
    try {
      const errBody = (await response.json()) as { message?: string; title?: string };
      detail = String(errBody.message || errBody.title || "")
        .trim()
        .slice(0, 140);
    } catch {
      // ignore non-JSON error body
    }
    throw new AuthError(
      response.status >= 400 && response.status < 500 ? 400 : 503,
      detail
        ? `Bunny Stream error: ${detail}`
        : `Bunny Stream returned HTTP ${response.status}. Retry later.`,
    );
  }
  return (await response.json()) as Record<string, unknown>;
}

export async function bunnyCreateVideo(title: string) {
  const libraryId = requireEnv("BUNNY_STREAM_LIBRARY_ID").trim();
  const apiKey = requireEnv("BUNNY_STREAM_API_KEY").trim();
  const created = await bunnyRequest("videos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  const videoId = typeof created.guid === "string" ? created.guid.trim() : "";
  if (!isBunnyVideoId(videoId)) {
    throw new AuthError(503, "Bunny Stream did not return a valid video ID.");
  }
  const expirationTime = Math.floor(Date.now() / 1000) + 3600;
  const signature = createHash("sha256")
    .update(`${libraryId}${apiKey}${expirationTime}${videoId}`)
    .digest("hex");
  return {
    provider: "bunny" as const,
    videoId,
    libraryId,
    expirationTime,
    signature,
    uploadLink: "https://video.bunnycdn.com/tusupload",
    fields: {} as Record<string, string>,
  };
}

export async function bunnyVideoStatus(videoId: string) {
  const d = await bunnyRequest(`videos/${encodeURIComponent(videoId)}`, { method: "GET" });
  const rawStatus = typeof d.status === "number" ? d.status : -1;
  const resolutions =
    typeof d.availableResolutions === "string" ? d.availableResolutions.trim() : "";
  const status =
    rawStatus === 4 || (rawStatus === 3 && resolutions.length > 0)
      ? "ready"
      : rawStatus === 5 || rawStatus === 6
        ? "error"
        : rawStatus === 2 || rawStatus === 3
          ? "Processing"
          : "Queued";
  const duration = typeof d.length === "number" ? Math.ceil(d.length) : 0;
  const cdnHost = process.env.BUNNY_CDN_HOSTNAME?.trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const thumbFile = typeof d.thumbnailFileName === "string" ? d.thumbnailFileName.trim() : "";
  const posterUrl =
    configuredValue(cdnHost) && thumbFile
      ? `https://${cdnHost}/${encodeURIComponent(videoId)}/${encodeURIComponent(thumbFile)}`
      : null;
  return { status, duration, posterUrl };
}

export async function bunnyDeleteVideo(videoId: string) {
  await bunnyRequest(`videos/${encodeURIComponent(videoId)}`, { method: "DELETE" });
}

export function bunnyPlaybackEmbed(videoId: string, accessExpiresAt?: string | null): string {
  const libraryId = requireEnv("BUNNY_STREAM_LIBRARY_ID").trim();
  const baseUrl = `https://iframe.mediadelivery.net/embed/${encodeURIComponent(libraryId)}/${encodeURIComponent(videoId)}`;
  const tokenKey = process.env.BUNNY_STREAM_TOKEN_KEY?.trim() ?? "";
  if (!configuredValue(tokenKey)) {
    return `${baseUrl}?autoplay=false&preload=true`;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const parsedExpiry = accessExpiresAt ? Math.floor(Date.parse(accessExpiresAt) / 1000) : NaN;
  const expires = Number.isFinite(parsedExpiry)
    ? Math.max(nowSec + 60, Math.min(nowSec + 14400, parsedExpiry))
    : nowSec + 14400;
  const token = createHash("sha256").update(`${tokenKey}${videoId}${expires}`).digest("hex");
  return `${baseUrl}?token=${token}&expires=${expires}&autoplay=false&preload=true`;
}
