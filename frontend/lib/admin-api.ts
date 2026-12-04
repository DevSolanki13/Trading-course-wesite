export class AdminError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const ADMIN_CACHE_TTL_MS = 15_000;
const adminGetCache = new Map<string, { data: unknown; expiresAt: number }>();
const adminInFlight = new Map<string, Promise<unknown>>();

export function clearAdminApiCache(prefix?: string) {
  if (!prefix) {
    adminGetCache.clear();
    adminInFlight.clear();
    return;
  }
  for (const key of adminGetCache.keys()) {
    if (key.startsWith(prefix)) adminGetCache.delete(key);
  }
  for (const key of adminInFlight.keys()) {
    if (key.startsWith(prefix)) adminInFlight.delete(key);
  }
}

export async function adminApi<T>(
  path: string,
  payload?: unknown,
  options?: { fresh?: boolean },
): Promise<T> {
  if (payload !== undefined) {
    const r = await fetch(`/api/admin/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const d = await r.json();
    if (!r.ok)
      throw new AdminError(d.error ?? "This operation could not be completed.", r.status, d.code);
    clearAdminApiCache();
    return d;
  }

  const isFresh = options?.fresh === true;
  const cached = !isFresh ? adminGetCache.get(path) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data as T;
  }

  const existing = !isFresh ? adminInFlight.get(path) : undefined;
  if (existing) {
    return existing as Promise<T>;
  }

  const request = fetch(`/api/admin/${path}`, {
    method: "GET",
    cache: "no-store",
  })
    .then(async (r) => {
      const d = await r.json();
      if (!r.ok)
        throw new AdminError(d.error ?? "This operation could not be completed.", r.status, d.code);
      adminGetCache.set(path, { data: d, expiresAt: Date.now() + ADMIN_CACHE_TTL_MS });
      return d as T;
    })
    .finally(() => {
      if (!isFresh) {
        adminInFlight.delete(path);
      }
    });

  if (!isFresh) {
    adminInFlight.set(path, request);
  }
  return request;
}

export async function operation<T = { id?: string; courseId?: string; message: string }>(
  action: string,
  data: unknown,
) {
  return adminApi<T>("operations", { action, data });
}
export const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
export const when = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST"
    : "Not recorded";
export function formText(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}
export function formNumber(form: FormData, key: string) {
  return Number(form.get(key));
}
