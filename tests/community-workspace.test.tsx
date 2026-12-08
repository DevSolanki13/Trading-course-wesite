// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { CommunityWorkspace } from "../frontend/components/community/community-workspace";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const samplePosts = [
  {
    id: "post-1",
    post_type: "announcement",
    title: "Market Open Checklist",
    content: "Review **risk rules** at https://indianxtrade.in/rules before 9:15 AM.",
    image_url: null,
    link_url: "https://indianxtrade.in/rules",
    link_title: "Trading Rules Handbook",
    pinned: true,
    author_id: "admin-1",
    author_name: "Admin",
    created_at: "2026-12-08T08:00:00.000Z",
    updated_at: "2026-12-08T08:00:00.000Z",
    replies: [
      {
        id: "reply-1",
        post_id: "post-1",
        user_id: "student-1",
        author_name: "Aarav",
        author_role: "student",
        content: "Got it, thank you!",
        created_at: "2026-12-08T08:05:00.000Z",
      },
    ],
  },
  {
    id: "post-2",
    post_type: "message",
    title: null,
    content: "Good morning traders, NIFTY opening flat today.",
    image_url: null,
    link_url: null,
    link_title: null,
    pinned: false,
    author_id: "admin-1",
    author_name: "Admin",
    created_at: "2026-12-08T07:30:00.000Z",
    updated_at: "2026-12-08T07:30:00.000Z",
    replies: [],
  },
];

describe("CommunityWorkspace", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders chat stream, pinned bar, link embed, and lets admin send an auto-pinned announcement", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify({ posts: samplePosts, unreadCount: 0 }), {
          status: 200,
        });
      }
      const parsed = JSON.parse(String(init.body));
      if (parsed.action === "create_post") {
        return new Response(
          JSON.stringify({
            post: {
              id: "post-3",
              post_type: parsed.post_type,
              title: parsed.title ?? null,
              content: parsed.content,
              image_url: null,
              link_url: parsed.link_url ?? null,
              link_title: parsed.link_title ?? null,
              pinned: parsed.post_type === "announcement",
              author_id: "admin-1",
              author_name: "Admin",
              created_at: "2026-12-08T09:00:00.000Z",
              updated_at: "2026-12-08T09:00:00.000Z",
              replies: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CommunityWorkspace mode="admin" currentUserId="admin-1" />);

    expect(await screen.findByText("Market Open Checklist")).toBeInTheDocument();
    expect(screen.getByText("Trading Rules Handbook")).toBeInTheDocument();
    expect(screen.getByText(/Good morning traders/i)).toBeInTheDocument();

    // Switch to Announcement (auto-pinned) and attach link
    fireEvent.click(screen.getByRole("radio", { name: /Announcement/i }));
    fireEvent.change(screen.getByLabelText("Post title"), {
      target: { value: "Live Q&A Tonight" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Embed link/i }));
    fireEvent.change(screen.getByLabelText("Embed link URL"), {
      target: { value: "https://indianxtrade.in/live" },
    });
    fireEvent.change(screen.getByLabelText("Embed link label"), {
      target: { value: "Join Live Room" },
    });
    const postBox = screen.getByRole("textbox", { name: "Post message" });
    postBox.innerHTML = "Join at <strong><em>8 PM IST</em></strong>.";
    fireEvent.input(postBox);
    fireEvent.click(screen.getByRole("button", { name: /Publish & Pin/i }));

    await waitFor(() => {
      expect(screen.getByText("Live Q&A Tonight")).toBeInTheDocument();
      expect(screen.getByText("Join Live Room")).toBeInTheDocument();
    });
  });

  it("marks unread as 0 and allows enrolled student to reply", async () => {
    const onUnreadChange = vi.fn();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify({ posts: samplePosts, unreadCount: 2 }), {
          status: 200,
        });
      }
      const parsed = JSON.parse(String(init.body));
      if (parsed.action === "reply") {
        return new Response(
          JSON.stringify({
            reply: {
              id: "reply-2",
              post_id: parsed.postId,
              user_id: "student-1",
              author_name: "Aarav",
              author_role: "student",
              content: parsed.content,
              created_at: "2026-12-08T09:10:00.000Z",
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true, unreadCount: 0 }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <CommunityWorkspace
        mode="student"
        currentUserId="student-1"
        onUnreadChange={onUnreadChange}
      />,
    );

    expect(await screen.findByText("Market Open Checklist")).toBeInTheDocument();
    expect(onUnreadChange).toHaveBeenCalledWith(0);

    const replyButtons = screen.getAllByRole("button", { name: /^Reply$/i });
    fireEvent.click(replyButtons[0]);

    const replyInput = screen.getByLabelText("Reply text");
    fireEvent.change(replyInput, { target: { value: "Looking forward to it!" } });
    fireEvent.click(screen.getByRole("button", { name: /Send/i }));

    await waitFor(() => {
      expect(screen.getByText("Looking forward to it!")).toBeInTheDocument();
    });

    // Students cannot see the Edit message button
    expect(screen.queryByRole("button", { name: /Edit message/i })).not.toBeInTheDocument();
  });

  it("allows admin to edit an existing post inline", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify({ posts: samplePosts, unreadCount: 0 }), {
          status: 200,
        });
      }
      const parsed = JSON.parse(String(init.body));
      if (parsed.action === "update_post") {
        return new Response(
          JSON.stringify({
            post: {
              ...samplePosts[1],
              content: parsed.content,
              updated_at: "2026-12-08T09:15:00.000Z",
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CommunityWorkspace mode="admin" currentUserId="admin-1" />);

    expect(await screen.findByText(/Good morning traders/i)).toBeInTheDocument();
    const editButtons = screen.getAllByRole("button", { name: /Edit message/i });
    fireEvent.click(editButtons[1]);

    const editBox = screen.getByRole("textbox", { name: "Edit post message" });
    editBox.innerHTML = "Updated market note: <strong><em>NIFTY gap up</em></strong>.";
    fireEvent.input(editBox);
    fireEvent.click(screen.getByRole("button", { name: /Save changes/i }));

    await waitFor(() => {
      expect(screen.getByText(/Updated market note:/i)).toBeInTheDocument();
      expect(screen.getByText("NIFTY gap up")).toBeInTheDocument();
    });
  });

  it("requires 2-step confirmation before deleting a post", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify({ posts: samplePosts, unreadCount: 0 }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CommunityWorkspace mode="admin" currentUserId="admin-1" />);

    expect(await screen.findByText(/Good morning traders/i)).toBeInTheDocument();
    const deleteButtons = screen.getAllByRole("button", { name: /Delete message/i });
    fireEvent.click(deleteButtons[1]);

    // Confirm & Cancel appear; post is still present until Confirm is clicked
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
    expect(screen.getByText(/Good morning traders/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => {
      expect(screen.queryByText(/Good morning traders/i)).not.toBeInTheDocument();
    });
  });

  it("lets non-enrolled students view feed and replies but hides reply input when canReply is false", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ posts: samplePosts, unreadCount: 0 }), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CommunityWorkspace mode="student" currentUserId="student-free" canReply={false} />);

    expect(await screen.findByText("Market Open Checklist")).toBeInTheDocument();
    expect(screen.getByText("Purchase a course to reply")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /1 reply/i }));
    expect(screen.getByText("Got it, thank you!")).toBeInTheDocument();
    expect(screen.queryByLabelText("Reply text")).not.toBeInTheDocument();
    expect(
      screen.getByText("Purchase at least one course to join the discussion."),
    ).toBeInTheDocument();
  });
});
