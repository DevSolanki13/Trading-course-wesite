import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminApi, clearAdminApiCache, operation } from "../frontend/lib/admin-api";

const mockFetch = vi.fn();

beforeEach(() => {
  clearAdminApiCache();
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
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
    mockFetch.mockImplementation(
      async () => ({ ok: true, json: async () => ({ items: ["course-1"] }) }),
    );

    const [a, b] = await Promise.all([
      adminApi<{ items: string[] }>("courses"),
      adminApi<{ items: string[] }>("courses"),
    ]);

    expect(a).toEqual(b);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
