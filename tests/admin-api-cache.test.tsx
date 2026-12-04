import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminApi, clearAdminApiCache, operation } from "../frontend/lib/admin-api";

const mockFetch = vi.fn();

beforeEach(() => {
  clearAdminApiCache();
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("adminApi in-memory cache", () => {
  it("caches GET requests and invalidates on POST mutations", async () => {
    mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return { ok: true, json: async () => ({ saved: true }) };
      }
      return { ok: true, json: async () => ({ count: mockFetch.mock.calls.length }) };
    });

    const first = await adminApi<{ count: number }>("overview");
    const second = await adminApi<{ count: number }>("overview");
    expect(first).toEqual(second);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await operation("settings", { version: 1 });
    const third = await adminApi<{ count: number }>("overview");
    expect(third.count).toBe(3);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("deduplicates concurrent identical GET requests", async () => {
    mockFetch.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ items: ["course-1"] }),
    }));

    const [a, b] = await Promise.all([
      adminApi<{ items: string[] }>("courses"),
      adminApi<{ items: string[] }>("courses"),
    ]);

    expect(a).toEqual(b);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("bypasses cache and in-flight coalescing when fresh is true", async () => {
    let resolvePending!: (value: unknown) => void;
    mockFetch
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ course: { id: "c1", version: 2 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ course: { id: "c1", version: 3 } }),
      });

    const p1 = adminApi<{ course: { id: string; version: number } }>("course?id=c1");
    const p2 = adminApi<{ course: { id: string; version: number } }>("course?id=c1");
    const freshWhileInFlight = adminApi<{ course: { id: string; version: number } }>(
      "course?id=c1",
      undefined,
      { fresh: true },
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(await freshWhileInFlight).toEqual({ course: { id: "c1", version: 2 } });

    resolvePending({ ok: true, json: async () => ({ course: { id: "c1", version: 1 } }) });
    expect(await p1).toEqual({ course: { id: "c1", version: 1 } });
    expect(await p2).toEqual({ course: { id: "c1", version: 1 } });

    const cached = await adminApi<{ course: { id: string; version: number } }>("course?id=c1");
    expect(cached).toEqual({ course: { id: "c1", version: 1 } });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const freshAfterCache = await adminApi<{ course: { id: string; version: number } }>(
      "course?id=c1",
      undefined,
      { fresh: true },
    );
    expect(freshAfterCache).toEqual({ course: { id: "c1", version: 3 } });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("expires cached GET responses after 15 seconds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T00:00:00Z"));

    let calls = 0;
    mockFetch.mockImplementation(async () => {
      calls += 1;
      return { ok: true, json: async () => ({ calls }) };
    });

    expect(await adminApi<{ calls: number }>("overview")).toEqual({ calls: 1 });

    vi.advanceTimersByTime(14_000);
    expect(await adminApi<{ calls: number }>("overview")).toEqual({ calls: 1 });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2_000);
    expect(await adminApi<{ calls: number }>("overview")).toEqual({ calls: 2 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
