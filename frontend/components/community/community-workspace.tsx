"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";
import {
  ArrowSquareOut,
  CaretDown,
  CaretUp,
  ChatText,
  ChatsCircle,
  Image as ImageIcon,
  Link as LinkIcon,
  MegaphoneSimple,
  PaperPlaneTilt,
  PencilSimple,
  PushPin,
  PushPinSlash,
  Trash,
  X,
} from "@phosphor-icons/react";
import { RichMessageEditor } from "./rich-message-editor";
import {
  extractDomainLabel,
  MAX_COMMUNITY_LINK_TITLE_LENGTH,
  MAX_COMMUNITY_POST_LENGTH,
  MAX_COMMUNITY_REPLY_LENGTH,
  MAX_COMMUNITY_TITLE_LENGTH,
  parseTextWithLinks,
  type CommunityPost,
  type CommunityPostType,
  type CommunityWsEvent,
} from "../../../shared/community";
import "../../styles/community.css";

interface CommunityWorkspaceProps {
  mode: "admin" | "student";
  currentUserId?: string;
  canReply?: boolean;
  onUnreadChange?: (count: number) => void;
}

const POLL_INTERVAL_MS = 15_000;

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

async function uploadCommunityPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.readAsDataURL(file);
  });

  const response = await fetch("/api/community/images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: dataUrl }),
  });
  const data = await response.json();
  if (!response.ok || !data.imageUrl) {
    throw new Error(data.error || "Image upload failed.");
  }
  return data.imageUrl as string;
}

function InlineFormattedLine({ text }: { text: string }) {
  const segments = parseTextWithLinks(text);
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.kind === "link") {
          return (
            <a
              key={`${idx}-${seg.href}`}
              href={seg.href}
              target="_blank"
              rel="noopener noreferrer"
              className="community-post-link"
            >
              {seg.value}
            </a>
          );
        }
        if (seg.kind === "bold_italic") {
          return (
            <strong key={idx}>
              <em>
                <InlineFormattedLine text={seg.value} />
              </em>
            </strong>
          );
        }
        if (seg.kind === "bold") {
          return (
            <strong key={idx}>
              <InlineFormattedLine text={seg.value} />
            </strong>
          );
        }
        if (seg.kind === "italic") {
          return (
            <em key={idx}>
              <InlineFormattedLine text={seg.value} />
            </em>
          );
        }
        if (seg.kind === "underline") {
          return (
            <u key={idx}>
              <InlineFormattedLine text={seg.value} />
            </u>
          );
        }
        if (seg.kind === "code") {
          return (
            <code key={idx} className="community-inline-code">
              {seg.value}
            </code>
          );
        }
        return <span key={idx}>{seg.value}</span>;
      })}
    </>
  );
}

function FormattedMessageBody({ text }: { text: string }) {
  const hasBullets = /^\s*[-*•]\s+/m.test(text);
  if (!hasBullets) {
    return (
      <div className="community-formatted-body community-formatted-prewrap">
        <InlineFormattedLine text={text} />
      </div>
    );
  }

  // Group consecutive non-bullet lines together so multi-line **bold**/*italic*/`code` spans stay intact.
  const lines = text.split(/\r?\n/);
  const blocks: Array<{ kind: "p"; lines: string[] } | { kind: "ul"; items: string[] }> = [];

  for (const line of lines) {
    const bulletMatch = /^\s*[-*•]\s+(.+)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (bulletMatch) {
      if (last && last.kind === "ul") {
        last.items.push(bulletMatch[1]);
      } else {
        blocks.push({ kind: "ul", items: [bulletMatch[1]] });
      }
    } else if (last && last.kind === "p") {
      last.lines.push(line);
    } else {
      blocks.push({ kind: "p", lines: [line] });
    }
  }

  return (
    <div className="community-formatted-body">
      {blocks.map((block, idx) =>
        block.kind === "ul" ? (
          <ul key={idx}>
            {block.items.map((item, itemIdx) => (
              <li key={itemIdx}>
                <InlineFormattedLine text={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={idx} className="community-formatted-prewrap">
            <InlineFormattedLine text={block.lines.join("\n").trim()} />
          </p>
        ),
      )}
    </div>
  );
}

export function CommunityWorkspace({
  mode,
  currentUserId,
  canReply = true,
  onUnreadChange,
}: CommunityWorkspaceProps) {
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [typingEntries, setTypingEntries] = useState<
    Array<{
      userId: string;
      userName: string;
      role: string;
      postId: string | null;
      expiresAt: number;
    }>
  >([]);
  const wsRef = useRef<WebSocket | null>(null);
  const typingStopTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Admin composer state
  const [postType, setPostType] = useState<CommunityPostType>("message");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [showLinkFields, setShowLinkFields] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [composerResetSignal, setComposerResetSignal] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const streamEndRef = useRef<HTMLDivElement>(null);
  const postRefs = useRef<Record<string, HTMLElement | null>>({});
  const initialScrollDone = useRef(false);

  // Per-post reply, delete-confirm & edit state
  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(() => new Set());
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editLinkUrl, setEditLinkUrl] = useState("");
  const [editLinkTitle, setEditLinkTitle] = useState("");
  const [editImageUrl, setEditImageUrl] = useState<string | null>(null);
  const [uploadingEditImage, setUploadingEditImage] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editResetSignal, setEditResetSignal] = useState(0);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  async function loadFeed(options?: { silent?: boolean; signal?: AbortSignal }) {
    const silent = options?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const response = await fetch("/api/community", {
        cache: "no-store",
        signal: options?.signal,
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.posts)) {
        throw new Error(data.error || "Community could not be loaded.");
      }
      setPosts(data.posts);
      if (mode === "student") {
        onUnreadChange?.(0);
        void fetch("/api/community", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mark_read" }),
        }).catch(() => undefined);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      if (!silent) {
        setError(err instanceof Error ? err.message : "Community could not be loaded.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void loadFeed({ signal: controller.signal });
      }
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // WebSocket live connection with exponential-backoff reconnect & resync
  useEffect(() => {
    if (typeof window === "undefined" || typeof WebSocket === "undefined") return;
    let disposed = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let hasConnectedOnce = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        attempt = 0;
        setWsConnected(true);
        if (hasConnectedOnce) {
          void loadFeed({ silent: true });
        }
        hasConnectedOnce = true;
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as CommunityWsEvent;
          if (msg.type === "post_created") {
            setPosts((prev) =>
              prev.some((p) => p.id === msg.post.id) ? prev : [...prev, msg.post],
            );
            setTypingEntries((prev) =>
              prev.filter((t) => !(t.userId === msg.post.author_id && t.postId === null)),
            );
            if (mode === "student") {
              onUnreadChange?.(0);
              void fetch("/api/community", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "mark_read" }),
              }).catch(() => undefined);
            }
          } else if (msg.type === "post_updated") {
            setPosts((prev) =>
              prev.map((item) =>
                item.id === msg.post.id ? { ...msg.post, replies: item.replies } : item,
              ),
            );
          } else if (msg.type === "post_deleted") {
            setPosts((prev) => prev.filter((item) => item.id !== msg.postId));
          } else if (msg.type === "reply_created") {
            setPosts((prev) =>
              prev.map((post) =>
                post.id === msg.reply.post_id
                  ? post.replies.some((r) => r.id === msg.reply.id)
                    ? post
                    : { ...post, replies: [...post.replies, msg.reply] }
                  : post,
              ),
            );
            setTypingEntries((prev) =>
              prev.filter(
                (t) => !(t.userId === msg.reply.user_id && t.postId === msg.reply.post_id),
              ),
            );
          } else if (msg.type === "reply_deleted") {
            setPosts((prev) =>
              prev.map((post) =>
                post.id === msg.postId
                  ? { ...post, replies: post.replies.filter((r) => r.id !== msg.replyId) }
                  : post,
              ),
            );
          } else if (msg.type === "typing") {
            if (currentUserId && msg.userId === currentUserId) return;
            setTypingEntries((prev) => {
              const filtered = prev.filter(
                (t) => !(t.userId === msg.userId && t.postId === msg.postId),
              );
              if (!msg.active) return filtered;
              return [
                ...filtered,
                {
                  userId: msg.userId,
                  userName: msg.userName,
                  role: msg.role,
                  postId: msg.postId,
                  expiresAt: Date.now() + 3200,
                },
              ];
            });
          }
        } catch {
          /* ignore invalid WS frame */
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (wsRef.current === socket) wsRef.current = null;
        if (disposed) return;
        const delay = Math.min(15_000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      for (const timer of Object.values(typingStopTimers.current)) {
        clearTimeout(timer);
      }
      typingStopTimers.current = {};
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, mode]);

  // Prune expired typing indicators
  useEffect(() => {
    if (typingEntries.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingEntries((prev) => prev.filter((t) => t.expiresAt > now));
    }, 1000);
    return () => clearInterval(timer);
  }, [typingEntries.length]);

  // Fallback polling only when WebSocket is disconnected
  useEffect(() => {
    if (wsConnected) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (editingPostId) return;
      void loadFeed({ silent: true });
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingPostId, wsConnected]);

  useEffect(() => {
    if (!loading && posts.length > 0 && !initialScrollDone.current) {
      initialScrollDone.current = true;
      streamEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [loading, posts.length]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setLightboxImage(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxImage]);

  function emitTyping(postId: string | null, active: boolean) {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== 1) return;
    const key = postId ?? "main";
    if (typingStopTimers.current[key]) {
      clearTimeout(typingStopTimers.current[key]);
      delete typingStopTimers.current[key];
    }
    socket.send(JSON.stringify({ type: "typing", postId, active }));
    if (active) {
      typingStopTimers.current[key] = setTimeout(() => {
        if (wsRef.current?.readyState === 1) {
          wsRef.current.send(JSON.stringify({ type: "typing", postId, active: false }));
        }
      }, 2500);
    }
  }

  async function handleImageSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploadingImage(true);
    try {
      const nextUrl = await uploadCommunityPhoto(file);
      if (imageUrl) {
        void fetch("/api/community", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "discard_image", imageUrl }),
        }).catch(() => undefined);
      }
      setImageUrl(nextUrl);
      toast.success("Photo attached.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingImage(false);
    }
  }

  function handleRemoveDraftImage() {
    if (imageUrl) {
      void fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "discard_image", imageUrl }),
      }).catch(() => undefined);
    }
    setImageUrl(null);
  }

  async function submitPost() {
    if (publishing || uploadingImage) return;
    if (postType === "announcement" && !title.trim()) {
      toast.error("Please enter a title for your announcement.");
      return;
    }
    if (!content.trim()) {
      toast.error("Please enter a message before sending.");
      return;
    }

    setPublishing(true);
    try {
      const response = await fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_post",
          post_type: postType,
          title: title.trim() || undefined,
          content: content.trim(),
          image_url: imageUrl,
          link_url: linkUrl.trim() || undefined,
          link_title: linkTitle.trim() || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.post) {
        throw new Error(data.error || "Could not send post.");
      }
      setPosts((prev) =>
        prev.some((p) => p.id === (data.post as CommunityPost).id)
          ? prev
          : [...prev, data.post as CommunityPost],
      );
      emitTyping(null, false);
      setTitle("");
      setContent("");
      setComposerResetSignal((n) => n + 1);
      setImageUrl(null);
      setLinkUrl("");
      setLinkTitle("");
      setShowLinkFields(false);
      requestAnimationFrame(() => {
        streamEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      });
      toast.success(
        postType === "announcement" ? "Announcement sent and pinned at the top." : "Message sent.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send post.");
    } finally {
      setPublishing(false);
    }
  }

  function handlePublish(event: FormEvent) {
    event.preventDefault();
    void submitPost();
  }

  async function handleTogglePin(post: CommunityPost) {
    setBusyId(post.id);
    try {
      const response = await fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_pin",
          postId: post.id,
          pinned: !post.pinned,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.post) {
        throw new Error(data.error || "Could not update pin state.");
      }
      setPosts((prev) =>
        prev.map((item) => (item.id === post.id ? { ...item, pinned: !post.pinned } : item)),
      );
      toast.success(!post.pinned ? "Pinned to top." : "Unpinned.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update pin state.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePost(postId: string) {
    setBusyId(postId);
    try {
      const response = await fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_post", postId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete post.");
      setPosts((prev) => prev.filter((item) => item.id !== postId));
      setConfirmDeleteId(null);
      toast.success("Message deleted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete post.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReplySubmit(event: FormEvent, postId: string) {
    event.preventDefault();
    const draft = (replyDrafts[postId] ?? "").trim();
    if (!draft) return;

    setBusyId(`reply-${postId}`);
    try {
      const response = await fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reply", postId, content: draft }),
      });
      const data = await response.json();
      if (!response.ok || !data.reply) {
        throw new Error(data.error || "Could not send reply.");
      }
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? post.replies.some((r) => r.id === data.reply.id)
              ? post
              : { ...post, replies: [...post.replies, data.reply] }
            : post,
        ),
      );
      emitTyping(postId, false);
      setReplyDrafts((prev) => ({ ...prev, [postId]: "" }));
      setExpandedPosts((prev) => new Set(prev).add(postId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reply.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteReply(postId: string, replyId: string) {
    setBusyId(replyId);
    try {
      const response = await fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_reply", replyId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete reply.");
      setPosts((prev) =>
        prev.map((post) =>
          post.id === postId
            ? { ...post, replies: post.replies.filter((r) => r.id !== replyId) }
            : post,
        ),
      );
      toast.success("Reply removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete reply.");
    } finally {
      setBusyId(null);
    }
  }

  function toggleReplies(postId: string) {
    setExpandedPosts((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  }

  function jumpToPost(postId: string) {
    const el = postRefs.current[postId];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedPostId(postId);
    setTimeout(() => {
      setHighlightedPostId((curr) => (curr === postId ? null : curr));
    }, 1800);
  }

  function startEditPost(post: CommunityPost) {
    setConfirmDeleteId(null);
    setEditingPostId(post.id);
    setEditTitle(post.title ?? "");
    setEditContent(post.content);
    setEditLinkUrl(post.link_url ?? "");
    setEditLinkTitle(post.link_title ?? "");
    setEditImageUrl(post.image_url ?? null);
    setEditResetSignal((n) => n + 1);
  }

  function cancelEditPost() {
    setEditingPostId(null);
    setEditTitle("");
    setEditContent("");
    setEditLinkUrl("");
    setEditLinkTitle("");
    setEditImageUrl(null);
  }

  async function handleEditImageSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploadingEditImage(true);
    try {
      const nextUrl = await uploadCommunityPhoto(file);
      setEditImageUrl(nextUrl);
      toast.success("Photo updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingEditImage(false);
    }
  }

  async function saveEditPost(post: CommunityPost) {
    if (savingEdit || uploadingEditImage) return;
    if (post.post_type === "announcement" && !editTitle.trim()) {
      toast.error("Announcement title is required.");
      return;
    }
    if (!editContent.trim()) {
      toast.error("Message content is required.");
      return;
    }

    setSavingEdit(true);
    try {
      const response = await fetch("/api/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_post",
          postId: post.id,
          title: editTitle.trim() || undefined,
          content: editContent.trim(),
          image_url: editImageUrl,
          link_url: editLinkUrl.trim() || undefined,
          link_title: editLinkTitle.trim() || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.post) {
        throw new Error(data.error || "Could not update post.");
      }
      setPosts((prev) =>
        prev.map((item) => (item.id === post.id ? { ...data.post, replies: item.replies } : item)),
      );
      cancelEditPost();
      toast.success("Post updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update post.");
    } finally {
      setSavingEdit(false);
    }
  }

  function handleSaveEdit(event: FormEvent, post: CommunityPost) {
    event.preventDefault();
    void saveEditPost(post);
  }

  const pinnedPosts = useMemo(() => posts.filter((p) => p.pinned), [posts]);
  const latestPinned = pinnedPosts[pinnedPosts.length - 1];

  return (
    <section className="community-chat-shell" aria-label="Community chat">
      <header className="community-chat-header">
        <div className="community-chat-title-wrap">
          <h1>Community</h1>
          <p className="community-chat-subtitle">
            {mode === "admin"
              ? "Live updates & pinned announcements for enrolled students."
              : "Academy updates, trade notes, and pinned announcements."}
          </p>
        </div>
        <div className="community-stats">
          <span className="community-stat-pill">
            <PushPin size={13} weight="fill" />
            {pinnedPosts.length} pinned
          </span>
          <span className="community-stat-pill">
            <ChatsCircle size={13} />
            {posts.length} messages
          </span>
        </div>
      </header>

      {latestPinned && (
        <div className="community-pinned-bar" aria-label="Pinned announcements">
          <div className="community-pinned-summary">
            <button
              type="button"
              className="community-pinned-jump"
              onClick={() => jumpToPost(latestPinned.id)}
              title="Jump to pinned announcement"
            >
              <span className="community-pinned-icon" aria-hidden="true">
                <PushPin size={15} weight="fill" />
              </span>
              <span className="community-pinned-text">
                <span className="community-pinned-label">
                  Pinned announcement{pinnedPosts.length > 1 ? ` (${pinnedPosts.length})` : ""}
                </span>
                <span className="community-pinned-preview">
                  {latestPinned.title ? `${latestPinned.title} — ` : ""}
                  {latestPinned.content}
                </span>
              </span>
            </button>
            {pinnedPosts.length > 1 && (
              <button
                type="button"
                className="community-pinned-toggle"
                onClick={() => setPinnedOpen((v) => !v)}
              >
                <span>{pinnedOpen ? "Hide" : `All ${pinnedPosts.length}`}</span>
                {pinnedOpen ? <CaretUp size={13} /> : <CaretDown size={13} />}
              </button>
            )}
          </div>

          {pinnedOpen && pinnedPosts.length > 1 && (
            <div className="community-pinned-drawer">
              {[...pinnedPosts].reverse().map((pin) => (
                <div key={pin.id} className="community-pinned-row">
                  <button
                    type="button"
                    className="community-pinned-row-btn"
                    onClick={() => jumpToPost(pin.id)}
                  >
                    <span className="community-pinned-preview">
                      {pin.title ? <strong>{pin.title}: </strong> : null}
                      {pin.content}
                    </span>
                  </button>
                  {mode === "admin" && (
                    <button
                      type="button"
                      className="community-icon-btn"
                      onClick={() => void handleTogglePin(pin)}
                      title="Unpin"
                      aria-label="Unpin"
                    >
                      <PushPinSlash size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div ref={streamRef} className="community-chat-stream">
        {error && (
          <div className="community-empty" role="alert">
            <strong>Could not load Community</strong>
            <span>{error}</span>
            <button type="button" className="community-format-btn" onClick={() => void loadFeed()}>
              Try again
            </button>
          </div>
        )}

        {!error && loading && (
          <div className="community-empty">
            <span>Loading messages…</span>
          </div>
        )}

        {!error && !loading && posts.length === 0 && (
          <div className="community-empty">
            <ChatsCircle size={32} weight="duotone" />
            <strong>No messages yet</strong>
            <span>
              {mode === "admin"
                ? "Send a formatted message, photo, link, or pinned announcement below."
                : "Messages and pinned announcements from your instructor will appear here."}
            </span>
          </div>
        )}

        {!error &&
          !loading &&
          posts.map((post) => {
            const isExpanded = expandedPosts.has(post.id);
            const replyCount = post.replies.length;
            const draft = replyDrafts[post.id] ?? "";
            const isHighlighted = highlightedPostId === post.id;

            return (
              <article
                key={post.id}
                ref={(el) => {
                  postRefs.current[post.id] = el;
                }}
                className="community-msg"
              >
                <span className="community-avatar" aria-hidden="true">
                  {(post.author_name || "A").slice(0, 1).toUpperCase()}
                </span>

                <div
                  className={`community-bubble${post.pinned ? " is-pinned" : ""}${
                    isHighlighted ? " is-highlighted" : ""
                  }`}
                >
                  <div className="community-msg-head">
                    <div className="community-author-name-line">
                      <span className="community-author-name">{post.author_name}</span>
                      <span className="community-badge is-admin">Admin</span>
                      {post.pinned && (
                        <span className="community-badge is-pinned">
                          <PushPin size={11} weight="fill" />
                          Pinned
                        </span>
                      )}
                      <time className="community-timestamp" dateTime={post.created_at}>
                        {dateFormatter.format(new Date(post.created_at))} IST
                        {post.updated_at !== post.created_at ? " (edited)" : ""}
                      </time>
                    </div>

                    {mode === "admin" && (
                      <div className="community-card-controls">
                        {confirmDeleteId === post.id ? (
                          <div className="community-delete-confirm">
                            <span>Delete{replyCount > 0 ? ` (+${replyCount} replies)` : ""}?</span>
                            <button
                              type="button"
                              className="community-confirm-danger-btn"
                              onClick={() => void handleDeletePost(post.id)}
                              disabled={busyId === post.id}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              className="community-cancel-btn is-compact"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={busyId === post.id}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="community-icon-btn"
                              onClick={() =>
                                editingPostId === post.id ? cancelEditPost() : startEditPost(post)
                              }
                              disabled={busyId === post.id}
                              title="Edit message"
                              aria-label="Edit message"
                            >
                              <PencilSimple size={16} />
                            </button>
                            <button
                              type="button"
                              className="community-icon-btn"
                              onClick={() => void handleTogglePin(post)}
                              disabled={busyId === post.id}
                              title={post.pinned ? "Unpin" : "Pin to top"}
                              aria-label={post.pinned ? "Unpin" : "Pin to top"}
                            >
                              {post.pinned ? <PushPinSlash size={16} /> : <PushPin size={16} />}
                            </button>
                            <button
                              type="button"
                              className="community-icon-btn is-danger"
                              onClick={() => setConfirmDeleteId(post.id)}
                              disabled={busyId === post.id}
                              title="Delete message"
                              aria-label="Delete message"
                            >
                              <Trash size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {editingPostId === post.id && mode === "admin" ? (
                    <form
                      className="community-edit-form"
                      onSubmit={(e) => void handleSaveEdit(e, post)}
                    >
                      <input
                        type="text"
                        className="community-input"
                        placeholder={
                          post.post_type === "announcement"
                            ? "Announcement title (required)"
                            : "Optional headline"
                        }
                        maxLength={MAX_COMMUNITY_TITLE_LENGTH}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        required={post.post_type === "announcement"}
                        aria-label="Edit post title"
                      />
                      <RichMessageEditor
                        value={editContent}
                        onChange={setEditContent}
                        onSubmitShortcut={() => void saveEditPost(post)}
                        placeholder="Edit message…"
                        ariaLabel="Edit post message"
                        maxLength={MAX_COMMUNITY_POST_LENGTH}
                        resetSignal={editResetSignal}
                        initialMarkdown={post.content}
                      />
                      <div className="community-link-fields">
                        <input
                          type="url"
                          className="community-input"
                          placeholder="https://… (optional link URL)"
                          value={editLinkUrl}
                          onChange={(e) => setEditLinkUrl(e.target.value)}
                          aria-label="Edit link URL"
                        />
                        <input
                          type="text"
                          className="community-input"
                          placeholder="Link label (optional)"
                          maxLength={MAX_COMMUNITY_LINK_TITLE_LENGTH}
                          value={editLinkTitle}
                          onChange={(e) => setEditLinkTitle(e.target.value)}
                          aria-label="Edit link label"
                        />
                      </div>
                      {editImageUrl && (
                        <div className="community-image-preview">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={editImageUrl} alt="Edited attachment preview" />
                          <button
                            type="button"
                            className="community-image-remove"
                            onClick={() => setEditImageUrl(null)}
                            aria-label="Remove photo"
                          >
                            <X size={13} weight="bold" />
                          </button>
                        </div>
                      )}
                      <div className="community-edit-actions">
                        <input
                          ref={editFileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          hidden
                          onChange={(e) => void handleEditImageSelect(e)}
                        />
                        <button
                          type="button"
                          className="community-format-btn"
                          onClick={() => editFileInputRef.current?.click()}
                          disabled={uploadingEditImage || savingEdit}
                        >
                          <ImageIcon size={15} />
                          <span>
                            {uploadingEditImage
                              ? "Uploading…"
                              : editImageUrl
                                ? "Replace photo"
                                : "Attach photo"}
                          </span>
                        </button>
                        <div className="community-edit-buttons">
                          <button
                            type="button"
                            className="community-cancel-btn"
                            onClick={cancelEditPost}
                            disabled={savingEdit}
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="community-publish-btn"
                            disabled={savingEdit || uploadingEditImage || !editContent.trim()}
                          >
                            <span>{savingEdit ? "Saving…" : "Save changes"}</span>
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <>
                      {post.title && <h3 className="community-post-title">{post.title}</h3>}

                      {post.image_url && (
                        <button
                          type="button"
                          className="community-post-image-wrap"
                          onClick={() =>
                            setLightboxImage({
                              src: post.image_url!,
                              alt: post.title || "Community photo",
                            })
                          }
                          title="Click to enlarge photo"
                          aria-label="Enlarge photo"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={post.image_url}
                            alt={post.title || "Community photo"}
                            className="community-post-image"
                          />
                        </button>
                      )}

                      <FormattedMessageBody text={post.content} />

                      {post.link_url && (
                        <a
                          href={post.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="community-link-embed"
                        >
                          <div className="community-link-embed-info">
                            <span className="community-link-embed-domain">
                              {extractDomainLabel(post.link_url)}
                            </span>
                            <span className="community-link-embed-title">
                              {post.link_title || post.link_url}
                            </span>
                            <span className="community-link-embed-url">{post.link_url}</span>
                          </div>
                          <ArrowSquareOut size={18} />
                        </a>
                      )}
                    </>
                  )}

                  <div className="community-replies-bar">
                    {replyCount === 0 && !canReply ? (
                      <span className="community-reply-locked">Purchase a course to reply</span>
                    ) : (
                      <button
                        type="button"
                        className="community-reply-toggle"
                        onClick={() => toggleReplies(post.id)}
                        aria-expanded={isExpanded}
                      >
                        <ChatsCircle size={15} weight={isExpanded ? "fill" : "regular"} />
                        <span>
                          {replyCount === 0
                            ? "Reply"
                            : replyCount === 1
                              ? "1 reply"
                              : `${replyCount} replies`}
                        </span>
                      </button>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="community-replies-panel">
                      {post.replies.map((reply) => {
                        const canDelete =
                          mode === "admin" || (currentUserId && reply.user_id === currentUserId);
                        return (
                          <div key={reply.id} className="community-reply-item">
                            <div className="community-reply-head">
                              <div className="community-author-name-line">
                                <span className="community-author-name">{reply.author_name}</span>
                                {reply.author_role === "admin" && (
                                  <span className="community-badge is-admin">Admin</span>
                                )}
                                <time className="community-timestamp" dateTime={reply.created_at}>
                                  {dateFormatter.format(new Date(reply.created_at))}
                                </time>
                              </div>
                              {canDelete && (
                                <button
                                  type="button"
                                  className="community-icon-btn is-danger"
                                  onClick={() => void handleDeleteReply(post.id, reply.id)}
                                  disabled={busyId === reply.id}
                                  aria-label="Delete reply"
                                >
                                  <Trash size={14} />
                                </button>
                              )}
                            </div>
                            <p className="community-reply-text">
                              <InlineFormattedLine text={reply.content} />
                            </p>
                          </div>
                        );
                      })}

                      {canReply ? (
                        <form
                          className="community-reply-form"
                          onSubmit={(e) => void handleReplySubmit(e, post.id)}
                        >
                          <input
                            type="text"
                            className="community-input"
                            placeholder="Write a reply…"
                            maxLength={MAX_COMMUNITY_REPLY_LENGTH}
                            value={draft}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setReplyDrafts((prev) => ({ ...prev, [post.id]: nextVal }));
                              emitTyping(post.id, Boolean(nextVal.trim()));
                            }}
                            aria-label="Reply text"
                          />
                          <button
                            type="submit"
                            className="community-publish-btn"
                            disabled={!draft.trim() || busyId === `reply-${post.id}`}
                          >
                            <PaperPlaneTilt size={14} weight="fill" />
                            <span>Send</span>
                          </button>
                        </form>
                      ) : (
                        <p className="community-reply-locked">
                          Purchase at least one course to join the discussion.
                        </p>
                      )}
                      {(() => {
                        const threadTypers = typingEntries.filter((t) => t.postId === post.id);
                        if (!threadTypers.length) return null;
                        const label =
                          threadTypers.length === 1
                            ? `${threadTypers[0].userName} is typing…`
                            : `${threadTypers.length} people are typing…`;
                        return (
                          <div className="community-typing-indicator" aria-live="polite">
                            {label}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        <div ref={streamEndRef} />
      </div>

      {(() => {
        const mainTypers = typingEntries.filter((t) => t.postId === null);
        if (!mainTypers.length) return null;
        return (
          <div className="community-main-typing" aria-live="polite">
            <span className="community-live-dot" aria-hidden="true" />
            <span>{mainTypers[0].userName} is typing…</span>
          </div>
        );
      })()}

      {mode === "admin" && (
        <form className="community-dock-composer" onSubmit={handlePublish}>
          <div className="community-composer-top">
            <div className="community-type-switch" role="radiogroup" aria-label="Post type">
              <button
                type="button"
                role="radio"
                aria-checked={postType === "message"}
                className={`community-type-btn${postType === "message" ? " is-active" : ""}`}
                onClick={() => setPostType("message")}
              >
                <ChatText size={14} weight={postType === "message" ? "fill" : "regular"} />
                <span>Message</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={postType === "announcement"}
                className={`community-type-btn is-announcement${
                  postType === "announcement" ? " is-active" : ""
                }`}
                onClick={() => setPostType("announcement")}
              >
                <MegaphoneSimple
                  size={14}
                  weight={postType === "announcement" ? "fill" : "regular"}
                />
                <span>Announcement (Auto-pin)</span>
              </button>
            </div>
          </div>

          {postType === "announcement" && (
            <input
              type="text"
              className="community-input"
              placeholder="Announcement title (required)"
              maxLength={MAX_COMMUNITY_TITLE_LENGTH}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              aria-label="Post title"
            />
          )}

          {showLinkFields && (
            <div className="community-link-fields">
              <input
                type="url"
                className="community-input"
                placeholder="https://… (link URL)"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                aria-label="Embed link URL"
              />
              <input
                type="text"
                className="community-input"
                placeholder="Link label (optional)"
                maxLength={MAX_COMMUNITY_LINK_TITLE_LENGTH}
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                aria-label="Embed link label"
              />
            </div>
          )}

          {imageUrl && (
            <div className="community-image-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt="Attached preview" />
              <button
                type="button"
                className="community-image-remove"
                onClick={handleRemoveDraftImage}
                aria-label="Remove attached photo"
              >
                <X size={13} weight="bold" />
              </button>
            </div>
          )}

          <div className="community-composer-row">
            <RichMessageEditor
              value={content}
              onChange={(nextVal) => {
                setContent(nextVal);
                emitTyping(null, Boolean(nextVal.trim()));
              }}
              onSubmitShortcut={() => void submitPost()}
              placeholder={
                postType === "announcement"
                  ? "Write a pinned announcement… (Ctrl/Cmd+Enter to send)"
                  : "Write a message… (Ctrl/Cmd+Enter to send)"
              }
              ariaLabel="Post message"
              maxLength={MAX_COMMUNITY_POST_LENGTH}
              resetSignal={composerResetSignal}
              extraToolbarActions={
                <>
                  <button
                    type="button"
                    className={`community-format-btn${showLinkFields || linkUrl ? " is-active" : ""}`}
                    onClick={() => setShowLinkFields((v) => !v)}
                    title="Embed link card"
                    aria-label="Embed link"
                  >
                    <LinkIcon size={15} />
                    <span>Link</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => void handleImageSelect(e)}
                  />
                  <button
                    type="button"
                    className={`community-format-btn${imageUrl ? " is-active" : ""}`}
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage || publishing}
                    title="Attach photo"
                    aria-label="Attach photo"
                  >
                    <ImageIcon size={15} />
                    <span>{uploadingImage ? "Uploading…" : "Photo"}</span>
                  </button>
                </>
              }
            />
            <button
              type="submit"
              className="community-publish-btn"
              disabled={publishing || uploadingImage || !content.trim()}
            >
              <PaperPlaneTilt size={15} weight="fill" />
              <span>
                {publishing ? "Sending…" : postType === "announcement" ? "Publish & Pin" : "Send"}
              </span>
            </button>
          </div>
        </form>
      )}

      {lightboxImage && (
        <div
          className="community-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            className="community-lightbox-close"
            onClick={() => setLightboxImage(null)}
            aria-label="Close image preview"
          >
            <X size={20} weight="bold" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxImage.src}
            alt={lightboxImage.alt}
            className="community-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}
