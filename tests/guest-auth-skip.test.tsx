import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../frontend/components/auth-provider";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

function Consumer({ label = "Auth" }: { label?: string }) {
  const { user, ready, clear } = useAuth();
  return (
    <>
      <output aria-label={label}>{ready ? (user?.name ?? "Anonymous") : "Checking"}</output>
      <button onClick={clear}>Sign out</button>
    </>
  );
}

beforeEach(() => {
  route.pathname = "/";
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("guest /api/auth/me skip and multi-tab sync", () => {
  it("skips initial, navigation, and focus /api/auth/me fetches when hasSessionCookie is false", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const view = render(
      <AuthProvider hasSessionCookie={false}>
        <Consumer />
      </AuthProvider>,
    );

    expect(screen.getByLabelText("Auth")).toHaveTextContent("Anonymous");
    expect(fetcher).not.toHaveBeenCalled();

    route.pathname = "/courses";
    view.rerender(
      <AuthProvider hasSessionCookie={false}>
        <Consumer />
      </AuthProvider>,
    );
    expect(fetcher).not.toHaveBeenCalled();

    fireEvent.focus(window);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("refreshes /api/auth/me on a guest tab when BroadcastChannel receives a login sync message", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ user: { id: "user-1", name: "Synced Learner", role: "student" } }),
      );
    vi.stubGlobal("fetch", fetcher);

    render(
      <AuthProvider hasSessionCookie={false}>
        <Consumer />
      </AuthProvider>,
    );

    expect(screen.getByLabelText("Auth")).toHaveTextContent("Anonymous");
    expect(fetcher).not.toHaveBeenCalled();

    const otherTabChannel = new BroadcastChannel("mm-auth");
    await act(async () => {
      otherTabChannel.postMessage({ type: "login" });
    });

    await waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher).toHaveBeenCalledWith("/api/auth/me", { cache: "no-store" });
      expect(screen.getByLabelText("Auth")).toHaveTextContent("Synced Learner");
    });

    await act(async () => {
      otherTabChannel.postMessage({ type: "logout" });
    });

    await waitFor(() => {
      expect(screen.getByLabelText("Auth")).toHaveTextContent("Anonymous");
    });

    otherTabChannel.close();
  });

  it("refreshes /api/auth/me on a guest tab when localStorage storage event signals login", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ user: { id: "user-2", name: "Storage Learner", role: "student" } }),
      );
    vi.stubGlobal("fetch", fetcher);

    render(
      <AuthProvider hasSessionCookie={false}>
        <Consumer />
      </AuthProvider>,
    );

    expect(fetcher).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "mm-auth-sync",
          newValue: JSON.stringify({ type: "login", ts: Date.now() }),
        }),
      );
    });

    await waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText("Auth")).toHaveTextContent("Storage Learner");
    });

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "mm-auth-sync",
          newValue: JSON.stringify({ type: "logout", ts: Date.now() }),
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByLabelText("Auth")).toHaveTextContent("Anonymous");
    });
  });

  it("fetches /api/auth/me when hasSessionCookie is true and broadcasts login/logout notifications", async () => {
    const received: unknown[] = [];
    const listenerChannel = new BroadcastChannel("mm-auth");
    listenerChannel.onmessage = (event) => received.push(event.data);

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ user: { id: "user-3", name: "Active User" } }));
    vi.stubGlobal("fetch", fetcher);

    render(
      <AuthProvider hasSessionCookie={true}>
        <Consumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText("Auth")).toHaveTextContent("Active User");
    });

    await waitFor(() => {
      expect(received).toContainEqual({ type: "login" });
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Auth")).toHaveTextContent("Anonymous");
      expect(received).toContainEqual({ type: "logout" });
    });

    listenerChannel.close();
  });
});
