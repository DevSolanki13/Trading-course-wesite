"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type AuthUser = {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: "admin" | "student" | "support";
  aal?: string;
};
type AuthState = { user: AuthUser | null; ready: boolean };
const initialState: AuthState = { user: null, ready: false };
const AuthContext = createContext<AuthState & { clear: () => void }>({
  ...initialState,
  clear: () => {},
});

const AUTH_SYNC_CHANNEL = "mm-auth";
const AUTH_SYNC_STORAGE_KEY = "mm-auth-sync";

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({
  children,
  hasSessionCookie = true,
}: {
  children: React.ReactNode;
  hasSessionCookie?: boolean;
}) {
  const pathname = usePathname();
  const [state, setState] = useState<AuthState>(() =>
    hasSessionCookie ? initialState : { user: null, ready: true },
  );
  const pending = useRef<{ pathname: string; request: Promise<void> } | null>(null);
  const version = useRef(0);
  const mounted = useRef(false);
  const userRef = useRef<AuthUser | null>(null);
  const sessionSyncedRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const notifyAuthSync = useCallback((type: "login" | "logout") => {
    try {
      channelRef.current?.postMessage({ type });
    } catch {
      /* BroadcastChannel is optional */
    }
    try {
      window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, JSON.stringify({ type, ts: Date.now() }));
    } catch {
      /* Storage may be disabled */
    }
  }, []);

  const clear = useCallback(() => {
    version.current++;
    pending.current = null;
    userRef.current = null;
    sessionSyncedRef.current = false;
    setState({ user: null, ready: true });
    notifyAuthSync("logout");
  }, [notifyAuthSync]);

  const refresh = useCallback(
    (options?: { force?: boolean; fromSync?: boolean }) => {
      const force = options?.force ?? false;
      const fromSync = options?.fromSync ?? false;
      if (!force && !hasSessionCookie && !sessionSyncedRef.current && !userRef.current) {
        return Promise.resolve();
      }
      if (pending.current?.pathname === pathname && !force) return pending.current.request;
      const current = ++version.current;
      const request = fetch("/api/auth/me", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (mounted.current && current === version.current) {
            const nextUser: AuthUser | null = data?.user ?? null;
            const hadUser = Boolean(userRef.current);
            userRef.current = nextUser;
            if (!nextUser) {
              sessionSyncedRef.current = false;
            }
            setState({ user: nextUser, ready: true });
            if (!fromSync && !hadUser && nextUser) {
              notifyAuthSync("login");
            }
          }
        })
        .catch(() => {
          if (mounted.current && current === version.current) {
            userRef.current = null;
            sessionSyncedRef.current = false;
            setState({ user: null, ready: true });
          }
        })
        .finally(() => {
          if (pending.current?.request === request) pending.current = null;
        });
      pending.current = { pathname, request };
      return request;
    },
    [hasSessionCookie, notifyAuthSync, pathname],
  );

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hasSessionCookie && !sessionSyncedRef.current && !userRef.current) {
      setState((prev) => (prev.user === null && prev.ready ? prev : { user: null, ready: true }));
      return;
    }
    void refresh();
  }, [pathname, hasSessionCookie, refresh]);

  useEffect(() => {
    const onFocus = () => {
      if (!hasSessionCookie && !sessionSyncedRef.current && !userRef.current) return;
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [hasSessionCookie, refresh]);

  useEffect(() => {
    const handleSyncType = (type: unknown) => {
      if (type === "login") {
        sessionSyncedRef.current = true;
        void refreshRef.current({ force: true, fromSync: true });
      } else if (type === "logout") {
        version.current++;
        pending.current = null;
        userRef.current = null;
        sessionSyncedRef.current = false;
        setState({ user: null, ready: true });
      }
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
        channelRef.current = channel;
        channel.onmessage = (event: MessageEvent) => {
          handleSyncType((event.data as { type?: string } | null)?.type);
        };
      } catch {
        channel = null;
      }
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== AUTH_SYNC_STORAGE_KEY || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as { type?: string };
        handleSyncType(parsed?.type);
      } catch {
        handleSyncType(event.newValue);
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener("storage", onStorage);
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
      try {
        channel?.close();
      } catch {
        /* Ignore close errors */
      }
    };
  }, []);

  return <AuthContext.Provider value={{ ...state, clear }}>{children}</AuthContext.Provider>;
}
