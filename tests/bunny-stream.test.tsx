import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkConfiguration } from "../backend/config/environment";

vi.mock("server-only", () => ({}));

import {
  bunnyConfigured,
  bunnyCreateVideo,
  bunnyPlaybackEmbed,
  bunnyVideoStatus,
  isBunnyVideoId,
} from "../backend/video/bunny";
import { availableVideoProviders } from "../backend/admin/video";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("Bunny Stream integration", () => {
  it("detects Bunny UUIDs vs VdoCipher IDs and validates video environment config", () => {
    expect(isBunnyVideoId("3d7a9c1e-4b2f-4a8e-9c1d-7e2f8a1b3c4d")).toBe(true);
    expect(isBunnyVideoId("9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d")).toBe(false);

    const check = checkConfiguration("video", {
      BUNNY_STREAM_LIBRARY_ID: "123456",
      BUNNY_STREAM_API_KEY: "bunny-api-key-test",
    });
    expect(check.configured).toBe(true);
    expect(check.missing).toEqual([]);
  });

  it("creates TUS upload credentials with valid SHA-256 signature and maps video status", async () => {
    process.env.BUNNY_STREAM_LIBRARY_ID = "98765";
    process.env.BUNNY_STREAM_API_KEY = "secret-bunny-key";
    process.env.BUNNY_CDN_HOSTNAME = "vz-test-123.b-cdn.net";
    expect(bunnyConfigured()).toBe(true);

    const guid = "11111111-2222-4333-8444-555555555555";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ guid }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            guid,
            status: 4,
            length: 124.2,
            availableResolutions: "360p,720p,1080p",
            thumbnailFileName: "thumbnail.jpg",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const upload = await bunnyCreateVideo("Nifty Opening Range Lesson");
    expect(upload.provider).toBe("bunny");
    expect(upload.videoId).toBe(guid);
    expect(upload.libraryId).toBe("98765");
    expect(upload.uploadLink).toBe("https://video.bunnycdn.com/tusupload");

    const expectedSig = createHash("sha256")
      .update(`98765secret-bunny-key${upload.expirationTime}${guid}`)
      .digest("hex");
    expect(upload.signature).toBe(expectedSig);

    const status = await bunnyVideoStatus(guid);
    expect(status).toEqual({
      status: "ready",
      duration: 125,
      posterUrl: `https://vz-test-123.b-cdn.net/${guid}/thumbnail.jpg`,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("generates SHA-256 signed Bunny embed URL when BUNNY_STREAM_TOKEN_KEY is configured", () => {
    process.env.BUNNY_STREAM_LIBRARY_ID = "98765";
    process.env.BUNNY_STREAM_TOKEN_KEY = "token-secret-xyz";
    const guid = "11111111-2222-4333-8444-555555555555";
    const embedUrl = bunnyPlaybackEmbed(guid);
    const parsed = new URL(embedUrl);

    expect(parsed.origin).toBe("https://iframe.mediadelivery.net");
    expect(parsed.pathname).toBe(`/embed/98765/${guid}`);
    const expires = parsed.searchParams.get("expires");
    const token = parsed.searchParams.get("token");
    expect(expires).toBeTruthy();
    const expectedToken = createHash("sha256")
      .update(`token-secret-xyz${guid}${expires}`)
      .digest("hex");
    expect(token).toBe(expectedToken);
  });

  it("reports available video providers from environment configuration", () => {
    delete process.env.BUNNY_STREAM_LIBRARY_ID;
    delete process.env.BUNNY_STREAM_API_KEY;
    delete process.env.VDOCIPHER_API_SECRET;
    expect(availableVideoProviders()).toEqual({ bunny: false, vdocipher: false });

    process.env.BUNNY_STREAM_LIBRARY_ID = "123456";
    process.env.BUNNY_STREAM_API_KEY = "bunny-key";
    process.env.VDOCIPHER_API_SECRET = "vdo-secret";
    expect(availableVideoProviders()).toEqual({ bunny: true, vdocipher: true });
  });
});
