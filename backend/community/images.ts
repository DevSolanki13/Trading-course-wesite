import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { AuthError, body, json } from "../auth/http";
import { createPgAdminClient } from "../database/postgres";
import { localDatabase } from "../local/database";
import { localDemoEnabled } from "../purchase/mode";
import {
  COMMUNITY_IMAGE_URL_PATTERN,
  MAX_COMMUNITY_IMAGE_BYTES,
} from "../../shared/community";

/** Resizes and stores an uploaded community image (admin-only after caller checks). */
export async function uploadCommunityImage(request: Request) {
  const input = await body(request, Math.ceil(MAX_COMMUNITY_IMAGE_BYTES / 3) * 4 + 1024);
  const match =
    typeof input?.image === "string" &&
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.image);
  if (!match) throw new AuthError(400, "Choose a JPG, PNG or WebP photo.");
  const original = Buffer.from(match[2], "base64");
  if (!original.length || original.length > MAX_COMMUNITY_IMAGE_BYTES) {
    throw new AuthError(413, "Choose a photo smaller than 3 MB.");
  }

  let image: Buffer;
  try {
    const photo = sharp(original, { limitInputPixels: 40_000_000 });
    const metadata = await photo.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format ?? "")) {
      throw new Error("Unsupported");
    }
    image = await photo
      .rotate()
      .resize({ width: 1600, height: 1000, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new AuthError(400, "This photo could not be read. Choose another JPG, PNG or WebP.");
  }

  if (image.length > 512 * 1024) {
    throw new AuthError(413, "This photo is too detailed. Choose a smaller photo.");
  }

  const id = randomUUID();
  const content = image.toString("base64");
  if (localDemoEnabled()) {
    const db = await localDatabase();
    await db.exec(`
      create table if not exists public.community_images (
        id uuid primary key,
        content text not null,
        created_at timestamptz not null default now()
      );
    `);
    await db.query("insert into public.community_images (id, content) values ($1, $2)", [
      id,
      content,
    ]);
  } else {
    const { error } = await createPgAdminClient()
      .from("community_images")
      .insert({ id, content });
    if (error) throw new AuthError(503, "Photo could not be uploaded. Please try again.");
  }

  return json({ imageUrl: `/api/community/images/${id}` });
}

export async function getCommunityImage(id: string) {
  if (!COMMUNITY_IMAGE_URL_PATTERN.test(`/api/community/images/${id}`)) {
    return new Response(null, { status: 404 });
  }

  let content: string | undefined;
  if (localDemoEnabled()) {
    const db = await localDatabase();
    await db.exec(`
      create table if not exists public.community_images (
        id uuid primary key,
        content text not null,
        created_at timestamptz not null default now()
      );
    `);
    content = (
      await db.query<{ content: string }>(
        "select content from public.community_images where id = $1",
        [id],
      )
    ).rows[0]?.content;
  } else {
    const { data, error } = await createPgAdminClient()
      .from<{ content: string }>("community_images")
      .select("content")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new AuthError(503, "Image temporarily unavailable.");
    content = data?.content;
  }

  if (!content) return new Response(null, { status: 404 });

  return new Response(Uint8Array.from(Buffer.from(content, "base64")), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
