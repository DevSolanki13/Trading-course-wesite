export type CommunityPostType = "message" | "announcement";

export interface CommunityReply {
  id: string;
  post_id: string;
  user_id: string;
  author_name: string;
  author_role: "admin" | "support" | "student";
  content: string;
  created_at: string;
}

export interface CommunityPost {
  id: string;
  post_type: CommunityPostType;
  title: string | null;
  content: string;
  image_url: string | null;
  link_url: string | null;
  link_title: string | null;
  pinned: boolean;
  author_id: string | null;
  author_name: string;
  created_at: string;
  updated_at: string;
  replies: CommunityReply[];
}

export interface CreateCommunityPostInput {
  post_type: CommunityPostType;
  title?: string;
  content: string;
  image_url?: string | null;
  link_url?: string | null;
  link_title?: string | null;
}

export interface UpdateCommunityPostInput {
  postId: string;
  title?: string;
  content: string;
  image_url?: string | null;
  link_url?: string | null;
  link_title?: string | null;
}

export interface CommunityFeedPayload {
  posts: CommunityPost[];
  unreadCount: number;
}

export type CommunityWsEvent =
  | { type: "presence"; onlineCount: number }
  | {
      type: "typing";
      userId: string;
      userName: string;
      role: "admin" | "support" | "student";
      postId: string | null;
      active: boolean;
    }
  | { type: "post_created"; post: CommunityPost }
  | { type: "post_updated"; post: Omit<CommunityPost, "replies"> }
  | { type: "post_deleted"; postId: string }
  | { type: "reply_created"; reply: CommunityReply }
  | { type: "reply_deleted"; postId: string; replyId: string };

export const COMMUNITY_IMAGE_URL_PATTERN = /^\/api\/community\/images\/[0-9a-f-]{36}$/i;
export const MAX_COMMUNITY_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_COMMUNITY_POST_LENGTH = 4000;
export const MAX_COMMUNITY_TITLE_LENGTH = 140;
export const MAX_COMMUNITY_LINK_TITLE_LENGTH = 120;
export const MAX_COMMUNITY_REPLY_LENGTH = 1200;

export function isValidCommunityImageUrl(url: unknown): url is string {
  return typeof url === "string" && COMMUNITY_IMAGE_URL_PATTERN.test(url.trim());
}

export function normalizeSafeHttpUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export type TextSegment =
  | { kind: "text"; value: string }
  | { kind: "bold_italic"; value: string }
  | { kind: "bold"; value: string }
  | { kind: "italic"; value: string }
  | { kind: "underline"; value: string }
  | { kind: "code"; value: string }
  | { kind: "link"; value: string; href: string };

const INLINE_TOKEN_REGEX =
  /(https?:\/\/[^\s<>"')]+[^\s<>"'.,;:!?)])|\*\*\*([^*]+(?:\*(?!\*\*)[^*]+)*)\*\*\*|\*\*([^*]+(?:\*(?!\*)[^*]+)*)\*\*|\*([^*]+)\*|__([^_]+)__|`([^`]+)`/gi;

/** Splits text into formatted inline segments (bold+italic, bold, italic, underline, code, safe http/https links). */
export function parseTextWithLinks(input: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  for (const match of input.matchAll(INLINE_TOKEN_REGEX)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ kind: "text", value: input.slice(lastIndex, index) });
    }
    if (match[1]) {
      segments.push({ kind: "link", value: match[1], href: match[1] });
    } else if (match[2]) {
      segments.push({ kind: "bold_italic", value: match[2] });
    } else if (match[3]) {
      segments.push({ kind: "bold", value: match[3] });
    } else if (match[4]) {
      segments.push({ kind: "italic", value: match[4] });
    } else if (match[5]) {
      segments.push({ kind: "underline", value: match[5] });
    } else if (match[6]) {
      segments.push({ kind: "code", value: match[6] });
    }
    lastIndex = index + match[0].length;
  }
  if (lastIndex < input.length) {
    segments.push({ kind: "text", value: input.slice(lastIndex) });
  }
  return segments.length ? segments : [{ kind: "text", value: input }];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function inlineMarkdownToHtml(text: string): string {
  return parseTextWithLinks(text)
    .map((seg) => {
      if (seg.kind === "bold_italic")
        return `<strong><em>${inlineMarkdownToHtml(seg.value)}</em></strong>`;
      if (seg.kind === "bold") return `<strong>${inlineMarkdownToHtml(seg.value)}</strong>`;
      if (seg.kind === "italic") return `<em>${inlineMarkdownToHtml(seg.value)}</em>`;
      if (seg.kind === "underline") return `<u>${inlineMarkdownToHtml(seg.value)}</u>`;
      const safe = escapeHtml(seg.value);
      if (seg.kind === "code") return `<code>${safe}</code>`;
      return safe;
    })
    .join("");
}

/** Converts stored Community markdown into safe HTML for the WYSIWYG editor. */
export function markdownToSafeEditorHtml(markdown: string): string {
  if (!markdown) return "";
  const lines = markdown.split(/\r?\n/);
  const htmlParts: string[] = [];
  let inList = false;

  for (const line of lines) {
    const bulletMatch = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bulletMatch) {
      if (!inList) {
        htmlParts.push("<ul>");
        inList = true;
      }
      htmlParts.push(`<li>${inlineMarkdownToHtml(bulletMatch[1])}</li>`);
    } else {
      if (inList) {
        htmlParts.push("</ul>");
        inList = false;
      }
      htmlParts.push(line ? `<div>${inlineMarkdownToHtml(line)}</div>` : "<div><br></div>");
    }
  }
  if (inList) htmlParts.push("</ul>");
  return htmlParts.join("");
}
