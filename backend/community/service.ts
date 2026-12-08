import { randomUUID } from "node:crypto";
import { localDemoEnabled } from "../purchase/mode.ts";
import { purchaseCatalog } from "../purchase/repository.ts";
import {
  isValidCommunityImageUrl,
  MAX_COMMUNITY_LINK_TITLE_LENGTH,
  MAX_COMMUNITY_POST_LENGTH,
  MAX_COMMUNITY_REPLY_LENGTH,
  MAX_COMMUNITY_TITLE_LENGTH,
  normalizeSafeHttpUrl,
  type CommunityFeedPayload,
  type CommunityPost,
  type CommunityPostType,
  type CommunityReply,
  type CreateCommunityPostInput,
  type UpdateCommunityPostInput,
} from "../../shared/community.ts";

type PostRow = Omit<CommunityPost, "replies">;

const LOCAL_COMMUNITY_SCHEMA_SQL = `
  create table if not exists public.community_posts (
    id uuid primary key default gen_random_uuid(),
    post_type text not null default 'message' check (post_type in ('message', 'announcement')),
    title text,
    content text not null,
    image_url text,
    link_url text,
    link_title text,
    pinned boolean not null default false,
    author_id uuid,
    author_name text not null default 'Admin',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  alter table public.community_posts
    add column if not exists link_url text,
    add column if not exists link_title text;
  create table if not exists public.community_replies (
    id uuid primary key default gen_random_uuid(),
    post_id uuid not null references public.community_posts(id) on delete cascade,
    user_id uuid not null,
    author_name text not null,
    author_role text not null default 'student' check (author_role in ('admin', 'support', 'student')),
    content text not null,
    created_at timestamptz not null default now()
  );
  create table if not exists public.community_images (
    id uuid primary key,
    content text not null,
    created_at timestamptz not null default now()
  );
  create table if not exists public.community_reads (
    user_id uuid primary key,
    last_read_at timestamptz not null default now()
  );
`;

async function getLocalCommunityDb() {
  const { localDatabase } = await import("../local/database.ts");
  const db = await localDatabase();
  await db.exec(LOCAL_COMMUNITY_SCHEMA_SQL);
  return db;
}

function groupReplies(posts: PostRow[], replies: CommunityReply[]): CommunityPost[] {
  const byPost = new Map<string, CommunityReply[]>();
  for (const reply of replies) {
    const list = byPost.get(reply.post_id);
    if (list) list.push(reply);
    else byPost.set(reply.post_id, [reply]);
  }
  return posts.map((post) => ({
    ...post,
    replies: byPost.get(post.id) ?? [],
  }));
}

export async function hasEnrolledCourse(userId: string): Promise<boolean> {
  const courses = await purchaseCatalog(userId);
  return courses.some((c) => Boolean(c.owned || c.accessExpiresAt));
}

export async function listCommunityFeed(
  viewerId: string,
  isAdmin: boolean,
): Promise<CommunityFeedPayload> {
  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();

    const [postsRes, repliesRes, readRes] = await Promise.all([
      db.query<PostRow>(
        `select id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at
         from public.community_posts
         order by created_at asc`,
      ),
      db.query<CommunityReply>(
        `select id, post_id, user_id, author_name, author_role, content, created_at
         from public.community_replies
         order by created_at asc`,
      ),
      isAdmin
        ? Promise.resolve({ rows: [] as Array<{ last_read_at: string }> })
        : db.query<{ last_read_at: string }>(
            `select last_read_at from public.community_reads where user_id = $1`,
            [viewerId],
          ),
    ]);

    const posts = groupReplies(postsRes.rows, repliesRes.rows);
    const lastRead = readRes.rows[0]?.last_read_at
      ? new Date(readRes.rows[0].last_read_at).getTime()
      : 0;
    const unreadCount = isAdmin
      ? 0
      : posts.filter((p) => new Date(p.created_at).getTime() > lastRead).length;

    return { posts, unreadCount };
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const client = createPgAdminClient();

  const [postsRes, repliesRes, readRes] = await Promise.all([
    client
      .from<PostRow>("community_posts")
      .select(
        "id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at",
      )
      .order("created_at", { ascending: true }),
    client
      .from<CommunityReply>("community_replies")
      .select("id, post_id, user_id, author_name, author_role, content, created_at")
      .order("created_at", { ascending: true }),
    isAdmin
      ? Promise.resolve({ data: null as { last_read_at: string } | null, error: null })
      : client
          .from<{ last_read_at: string }>("community_reads")
          .select("last_read_at")
          .eq("user_id", viewerId)
          .maybeSingle(),
  ]);

  if (postsRes.error) throw new Error(postsRes.error.message || "Failed to load community posts.");
  if (repliesRes.error)
    throw new Error(repliesRes.error.message || "Failed to load community replies.");

  const posts = groupReplies(postsRes.data ?? [], repliesRes.data ?? []);
  const lastRead = readRes.data?.last_read_at ? new Date(readRes.data.last_read_at).getTime() : 0;
  const unreadCount = isAdmin
    ? 0
    : posts.filter((p) => new Date(p.created_at).getTime() > lastRead).length;

  return { posts, unreadCount };
}

export async function getCommunityUnreadCount(userId: string): Promise<number> {
  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const res = await db.query<{ count: string }>(
      `select count(*)::text as count
       from public.community_posts p
       where p.created_at > coalesce(
         (select r.last_read_at from public.community_reads r where r.user_id = $1),
         '1970-01-01T00:00:00Z'::timestamptz
       )`,
      [userId],
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const client = createPgAdminClient();
  const readRes = await client
    .from<{ last_read_at: string }>("community_reads")
    .select("last_read_at")
    .eq("user_id", userId)
    .maybeSingle();

  const lastRead = readRes.data?.last_read_at ?? "1970-01-01T00:00:00.000Z";
  const postsRes = await client
    .from<{ id: string; created_at: string }>("community_posts")
    .select("id, created_at")
    .gt("created_at", lastRead);

  if (postsRes.error || !postsRes.data) return 0;
  return postsRes.data.length;
}

export async function markCommunityRead(userId: string): Promise<void> {
  const now = new Date().toISOString();
  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    await db.query(
      `insert into public.community_reads (user_id, last_read_at)
       values ($1, $2)
       on conflict (user_id) do update set last_read_at = excluded.last_read_at`,
      [userId, now],
    );
    return;
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const { error } = await createPgAdminClient()
    .from("community_reads")
    .upsert({ user_id: userId, last_read_at: now }, { onConflict: "user_id" });
  if (error) throw new Error(error.message || "Failed to update read status.");
}

function validateCommunityPostFields(input: {
  title?: string;
  content: string;
  image_url?: string | null;
  link_url?: string | null;
  link_title?: string | null;
  requireTitle?: boolean;
}) {
  const content = typeof input.content === "string" ? input.content.trim() : "";
  if (!content) throw new Error("Message content is required.");
  if (content.length > MAX_COMMUNITY_POST_LENGTH) {
    throw new Error(`Message must be ${MAX_COMMUNITY_POST_LENGTH} characters or fewer.`);
  }

  const rawTitle = typeof input.title === "string" ? input.title.trim() : "";
  if (input.requireTitle && !rawTitle) {
    throw new Error("Announcement title is required.");
  }
  if (rawTitle.length > MAX_COMMUNITY_TITLE_LENGTH) {
    throw new Error(`Title must be ${MAX_COMMUNITY_TITLE_LENGTH} characters or fewer.`);
  }

  const imageUrl = input.image_url ? input.image_url.trim() : null;
  if (imageUrl && !isValidCommunityImageUrl(imageUrl)) {
    throw new Error("Invalid community image URL.");
  }

  const rawLinkUrl = typeof input.link_url === "string" ? input.link_url.trim() : "";
  let linkUrl: string | null = null;
  if (rawLinkUrl) {
    linkUrl = normalizeSafeHttpUrl(rawLinkUrl);
    if (!linkUrl) throw new Error("Link URL must start with http:// or https://.");
  }

  const rawLinkTitle = typeof input.link_title === "string" ? input.link_title.trim() : "";
  if (rawLinkTitle.length > MAX_COMMUNITY_LINK_TITLE_LENGTH) {
    throw new Error(`Link label must be ${MAX_COMMUNITY_LINK_TITLE_LENGTH} characters or fewer.`);
  }

  return {
    title: rawTitle || null,
    content,
    imageUrl,
    linkUrl,
    linkTitle: linkUrl ? rawLinkTitle || null : null,
  };
}

export async function createCommunityPost(
  input: CreateCommunityPostInput,
  author: { id: string; name: string },
): Promise<CommunityPost> {
  const postType: CommunityPostType =
    input.post_type === "announcement" ? "announcement" : "message";
  const {
    title,
    content: rawContent,
    imageUrl,
    linkUrl,
    linkTitle,
  } = validateCommunityPostFields({ ...input, requireTitle: postType === "announcement" });

  // Announcements are automatically pinned; normal messages start unpinned.
  const pinned = postType === "announcement";
  const now = new Date().toISOString();
  const id = randomUUID();
  const authorName = author.name.trim() || "Admin";

  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const res = await db.query<PostRow>(
      `insert into public.community_posts
         (id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       returning id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at`,
      [
        id,
        postType,
        title,
        rawContent,
        imageUrl,
        linkUrl,
        linkTitle,
        pinned,
        author.id,
        authorName,
        now,
        now,
      ],
    );
    return { ...res.rows[0], replies: [] };
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const { data, error } = await createPgAdminClient()
    .from<PostRow>("community_posts")
    .insert({
      id,
      post_type: postType,
      title,
      content: rawContent,
      image_url: imageUrl,
      link_url: linkUrl,
      link_title: linkTitle,
      pinned,
      author_id: author.id,
      author_name: authorName,
      created_at: now,
      updated_at: now,
    })
    .select(
      "id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at",
    )
    .single();

  if (error || !data) throw new Error(error?.message || "Failed to publish post.");
  return { ...data, replies: [] };
}

export async function togglePinCommunityPost(postId: string, pinned: boolean): Promise<PostRow> {
  const now = new Date().toISOString();
  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const res = await db.query<PostRow>(
      `update public.community_posts
       set pinned = $2, updated_at = $3
       where id = $1
       returning id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at`,
      [postId, pinned, now],
    );
    if (!res.rows[0]) throw new Error("Post not found.");
    return res.rows[0];
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const { data, error } = await createPgAdminClient()
    .from<PostRow>("community_posts")
    .update({ pinned, updated_at: now })
    .eq("id", postId)
    .select(
      "id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at",
    )
    .single();

  if (error || !data) throw new Error(error?.message || "Post not found.");
  return data;
}

function extractImageId(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  const match = /^\/api\/community\/images\/([0-9a-f-]{36})$/i.exec(imageUrl.trim());
  return match ? match[1] : null;
}

export async function deleteCommunityImageByUrl(
  imageUrl: string | null | undefined,
): Promise<void> {
  const imageId = extractImageId(imageUrl);
  if (!imageId) return;

  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    await db.query(`delete from public.community_images where id = $1`, [imageId]);
    return;
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  await createPgAdminClient().from("community_images").delete().eq("id", imageId);
}

export async function updateCommunityPost(input: UpdateCommunityPostInput): Promise<PostRow> {
  const postId = typeof input.postId === "string" ? input.postId.trim() : "";
  if (!postId) throw new Error("Post ID is required.");

  const {
    title,
    content: rawContent,
    imageUrl,
    linkUrl,
    linkTitle,
  } = validateCommunityPostFields(input);
  const rawTitle = title ?? "";
  const now = new Date().toISOString();

  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const existing = await db.query<{ post_type: CommunityPostType; image_url: string | null }>(
      `select post_type, image_url from public.community_posts where id = $1`,
      [postId],
    );
    if (!existing.rows[0]) throw new Error("Post not found.");
    if (existing.rows[0].post_type === "announcement" && !rawTitle) {
      throw new Error("Announcement title is required.");
    }

    const res = await db.query<PostRow>(
      `update public.community_posts
       set title = $2,
           content = $3,
           image_url = $4,
           link_url = $5,
           link_title = $6,
           updated_at = $7
       where id = $1
       returning id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at`,
      [postId, rawTitle || null, rawContent, imageUrl, linkUrl, linkTitle, now],
    );
    if (existing.rows[0].image_url && existing.rows[0].image_url !== imageUrl) {
      await deleteCommunityImageByUrl(existing.rows[0].image_url);
    }
    return res.rows[0];
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const client = createPgAdminClient();
  const { data: existing } = await client
    .from<{ post_type: CommunityPostType; image_url: string | null }>("community_posts")
    .select("post_type, image_url")
    .eq("id", postId)
    .maybeSingle();
  if (!existing) throw new Error("Post not found.");
  if (existing.post_type === "announcement" && !rawTitle) {
    throw new Error("Announcement title is required.");
  }

  const { data, error } = await client
    .from<PostRow>("community_posts")
    .update({
      title: rawTitle || null,
      content: rawContent,
      image_url: imageUrl,
      link_url: linkUrl,
      link_title: linkTitle,
      updated_at: now,
    })
    .eq("id", postId)
    .select(
      "id, post_type, title, content, image_url, link_url, link_title, pinned, author_id, author_name, created_at, updated_at",
    )
    .single();

  if (error || !data) throw new Error(error?.message || "Failed to update post.");
  if (existing.image_url && existing.image_url !== imageUrl) {
    await deleteCommunityImageByUrl(existing.image_url);
  }
  return data;
}

export async function deleteCommunityPost(postId: string): Promise<void> {
  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const res = await db.query<{ image_url: string | null }>(
      `delete from public.community_posts where id = $1 returning image_url`,
      [postId],
    );
    if (res.rows[0]?.image_url) {
      await deleteCommunityImageByUrl(res.rows[0].image_url);
    }
    return;
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const client = createPgAdminClient();
  const { data: existing } = await client
    .from<{ image_url: string | null }>("community_posts")
    .select("image_url")
    .eq("id", postId)
    .maybeSingle();
  const { error } = await client.from("community_posts").delete().eq("id", postId);
  if (error) throw new Error(error.message || "Failed to delete post.");
  if (existing?.image_url) {
    await deleteCommunityImageByUrl(existing.image_url);
  }
}

export async function createCommunityReply(
  postId: string,
  content: string,
  author: { id: string; name: string; role: "admin" | "support" | "student" },
): Promise<CommunityReply> {
  const trimmed = typeof content === "string" ? content.trim() : "";
  if (!trimmed) throw new Error("Reply cannot be empty.");
  if (trimmed.length > MAX_COMMUNITY_REPLY_LENGTH) {
    throw new Error(`Reply must be ${MAX_COMMUNITY_REPLY_LENGTH} characters or fewer.`);
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  const authorName = author.name.trim() || (author.role === "admin" ? "Admin" : "Student");

  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const exists = await db.query<{ id: string }>(
      `select id from public.community_posts where id = $1`,
      [postId],
    );
    if (!exists.rows[0]) throw new Error("Post not found.");

    const res = await db.query<CommunityReply>(
      `insert into public.community_replies
         (id, post_id, user_id, author_name, author_role, content, created_at)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning id, post_id, user_id, author_name, author_role, content, created_at`,
      [id, postId, author.id, authorName, author.role, trimmed, now],
    );
    return res.rows[0];
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const client = createPgAdminClient();
  const { data: post } = await client
    .from<{ id: string }>("community_posts")
    .select("id")
    .eq("id", postId)
    .maybeSingle();
  if (!post) throw new Error("Post not found.");

  const { data, error } = await client
    .from<CommunityReply>("community_replies")
    .insert({
      id,
      post_id: postId,
      user_id: author.id,
      author_name: authorName,
      author_role: author.role,
      content: trimmed,
      created_at: now,
    })
    .select("id, post_id, user_id, author_name, author_role, content, created_at")
    .single();

  if (error || !data) throw new Error(error?.message || "Failed to post reply.");
  return data;
}

export async function deleteCommunityReply(
  replyId: string,
  actorId: string,
  isAdmin: boolean,
): Promise<string> {
  if (localDemoEnabled()) {
    const db = await getLocalCommunityDb();
    const res = isAdmin
      ? await db.query<{ id: string; post_id: string }>(
          `delete from public.community_replies where id = $1 returning id, post_id`,
          [replyId],
        )
      : await db.query<{ id: string; post_id: string }>(
          `delete from public.community_replies where id = $1 and user_id = $2 returning id, post_id`,
          [replyId, actorId],
        );
    if (!res.rows[0]) throw new Error("Reply not found or not permitted.");
    return res.rows[0].post_id;
  }

  const { createPgAdminClient } = await import("../database/postgres.ts");
  const client = createPgAdminClient();
  const findRes = await client
    .from<{ post_id: string; user_id: string }>("community_replies")
    .select("post_id, user_id")
    .eq("id", replyId)
    .maybeSingle();
  if (!findRes.data) throw new Error("Reply not found or not permitted.");
  if (!isAdmin && findRes.data.user_id !== actorId) {
    throw new Error("Reply not found or not permitted.");
  }

  const { error } = await client.from("community_replies").delete().eq("id", replyId);
  if (error) throw new Error(error.message || "Failed to delete reply.");
  return findRes.data.post_id;
}
