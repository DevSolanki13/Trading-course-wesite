import { NextResponse } from "next/server";
import { canReplyInCommunity, requireCommunityAccess } from "@/backend/community/access";
import { broadcastCommunityEvent } from "@/backend/community/ws-hub";
import {
  createCommunityPost,
  createCommunityReply,
  deleteCommunityImageByUrl,
  deleteCommunityPost,
  deleteCommunityReply,
  getCommunityUnreadCount,
  listCommunityFeed,
  markCommunityRead,
  togglePinCommunityPost,
  updateCommunityPost,
} from "@/backend/community/service";
import type { CreateCommunityPostInput, UpdateCommunityPostInput } from "@/shared/community";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const access = await requireCommunityAccess();
    if ("error" in access) return access.error;

    const url = new URL(request.url);
    if (url.searchParams.get("summary") === "true") {
      const unreadCount = access.isStaff
        ? 0
        : await getCommunityUnreadCount(access.viewer.id);
      return NextResponse.json({ unreadCount });
    }

    const feed = await listCommunityFeed(access.viewer.id, access.isStaff);
    return NextResponse.json(feed);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load community." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireCommunityAccess();
    if ("error" in access) return access.error;

    const body = await request.json();
    const { action } = body ?? {};

    if (action === "mark_read") {
      await markCommunityRead(access.viewer.id);
      return NextResponse.json({ ok: true, unreadCount: 0 });
    }

    if (action === "reply") {
      if (!(await canReplyInCommunity(access.viewer, access.isStaff))) {
        return NextResponse.json(
          { error: "Purchase at least one course to reply in Community." },
          { status: 403 },
        );
      }
      const { postId, content } = body as { postId?: string; content?: string };
      if (!postId) {
        return NextResponse.json({ error: "Post ID is required." }, { status: 400 });
      }
      const reply = await createCommunityReply(postId, content ?? "", {
        id: access.viewer.id,
        name: access.viewer.name,
        role: access.viewer.role,
      });
      broadcastCommunityEvent({ type: "reply_created", reply });
      return NextResponse.json({ reply });
    }

    if (action === "delete_reply") {
      const { replyId } = body as { replyId?: string };
      if (!replyId) {
        return NextResponse.json({ error: "Reply ID is required." }, { status: 400 });
      }
      const postId = await deleteCommunityReply(replyId, access.viewer.id, access.isAdmin);
      broadcastCommunityEvent({ type: "reply_deleted", postId, replyId });
      return NextResponse.json({ ok: true });
    }

    if (!access.isAdmin) {
      return NextResponse.json(
        { error: "Unauthorized: Admin access required." },
        { status: 403 },
      );
    }

    if (action === "create_post") {
      const { post_type, title, content, image_url, link_url, link_title } =
        body as CreateCommunityPostInput;
      const post = await createCommunityPost(
        { post_type, title, content, image_url, link_url, link_title },
        { id: access.viewer.id, name: access.viewer.name },
      );
      broadcastCommunityEvent({ type: "post_created", post });
      return NextResponse.json({ post });
    }

    if (action === "toggle_pin") {
      const { postId, pinned } = body as { postId?: string; pinned?: boolean };
      if (!postId || typeof pinned !== "boolean") {
        return NextResponse.json(
          { error: "Post ID and pinned state are required." },
          { status: 400 },
        );
      }
      const post = await togglePinCommunityPost(postId, pinned);
      broadcastCommunityEvent({ type: "post_updated", post });
      return NextResponse.json({ post });
    }

    if (action === "update_post") {
      const { postId, title, content, image_url, link_url, link_title } =
        body as UpdateCommunityPostInput;
      const post = await updateCommunityPost({
        postId,
        title,
        content,
        image_url,
        link_url,
        link_title,
      });
      broadcastCommunityEvent({ type: "post_updated", post });
      return NextResponse.json({ post });
    }

    if (action === "delete_post") {
      const { postId } = body as { postId?: string };
      if (!postId) {
        return NextResponse.json({ error: "Post ID is required." }, { status: 400 });
      }
      await deleteCommunityPost(postId);
      broadcastCommunityEvent({ type: "post_deleted", postId });
      return NextResponse.json({ ok: true });
    }

    if (action === "discard_image") {
      const { imageUrl } = body as { imageUrl?: string };
      await deleteCommunityImageByUrl(imageUrl);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown community action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Community request failed." },
      { status: 400 },
    );
  }
}
