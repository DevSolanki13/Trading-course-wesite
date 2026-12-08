import type { WebSocket } from "ws";
import type { CommunityWsEvent } from "../../shared/community.ts";
import type { WsViewer } from "./ws-auth.ts";

const MAX_SOCKETS_PER_USER = 5;
const TYPING_THROTTLE_MS = 1500;
const HEARTBEAT_INTERVAL_MS = 30_000;

interface SocketMeta {
  viewer: WsViewer;
  isAlive: boolean;
}

interface CommunityWsHubState {
  socketsByUser: Map<string, Set<WebSocket>>;
  metaBySocket: Map<WebSocket, SocketMeta>;
  lastTypingBroadcast: Map<string, number>;
  heartbeatStarted: boolean;
}

declare global {
  var __communityWsHub: CommunityWsHubState | undefined;
}

function getHub(): CommunityWsHubState {
  if (!globalThis.__communityWsHub) {
    globalThis.__communityWsHub = {
      socketsByUser: new Map(),
      metaBySocket: new Map(),
      lastTypingBroadcast: new Map(),
      heartbeatStarted: false,
    };
  }
  return globalThis.__communityWsHub;
}

function sendJson(socket: WebSocket, payload: CommunityWsEvent) {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(payload));
  }
}

export function broadcastCommunityEvent(event: CommunityWsEvent, excludeSocket?: WebSocket): void {
  const hub = getHub();
  const serialized = JSON.stringify(event);
  for (const socket of hub.metaBySocket.keys()) {
    if (excludeSocket && socket === excludeSocket) continue;
    if (socket.readyState === 1) {
      socket.send(serialized);
    }
  }
}

export function getCommunityOnlineCount(): number {
  return getHub().socketsByUser.size;
}

export function ensureCommunityWsHeartbeat(): void {
  const hub = getHub();
  if (hub.heartbeatStarted) return;
  hub.heartbeatStarted = true;

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, ts] of hub.lastTypingBroadcast.entries()) {
      if (now - ts > TYPING_THROTTLE_MS * 2) {
        hub.lastTypingBroadcast.delete(key);
      }
    }
    for (const [socket, meta] of hub.metaBySocket.entries()) {
      if (!meta.isAlive) {
        socket.terminate();
        unregisterCommunitySocket(socket);
        continue;
      }
      meta.isAlive = false;
      try {
        socket.ping();
      } catch {
        socket.terminate();
        unregisterCommunitySocket(socket);
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  if (typeof timer.unref === "function") timer.unref();
}

export function registerCommunitySocket(socket: WebSocket, viewer: WsViewer): void {
  const hub = getHub();
  ensureCommunityWsHeartbeat();

  let userSockets = hub.socketsByUser.get(viewer.id);
  if (!userSockets) {
    userSockets = new Set();
    hub.socketsByUser.set(viewer.id, userSockets);
  }

  // Enforce per-user socket cap to prevent tab-flooding exhaustion
  if (userSockets.size >= MAX_SOCKETS_PER_USER) {
    const oldest = userSockets.values().next().value;
    if (oldest) {
      oldest.close(1008, "Too many open tabs");
      unregisterCommunitySocket(oldest);
    }
  }

  userSockets.add(socket);
  hub.metaBySocket.set(socket, { viewer, isAlive: true });

  socket.on("pong", () => {
    const meta = hub.metaBySocket.get(socket);
    if (meta) meta.isAlive = true;
  });

  socket.on("message", (raw) => {
    const meta = hub.metaBySocket.get(socket);
    if (!meta) return;
    try {
      const msg = JSON.parse(String(raw)) as {
        type?: string;
        postId?: string | null;
        active?: boolean;
      };
      if (msg.type === "ping") {
        meta.isAlive = true;
        return;
      }
      if (msg.type === "typing") {
        if (!meta.viewer.canReply) return;
        const active = Boolean(msg.active);
        const postId = typeof msg.postId === "string" ? msg.postId : null;
        // Students can only emit typing on reply threads (postId required); admins can emit on composer or replies.
        if (meta.viewer.role !== "admin" && !postId) return;

        const throttleKey = `${meta.viewer.id}:${postId ?? "main"}`;
        const now = Date.now();
        if (active) {
          const prev = hub.lastTypingBroadcast.get(throttleKey) ?? 0;
          if (now - prev < TYPING_THROTTLE_MS) return;
          hub.lastTypingBroadcast.set(throttleKey, now);
        } else {
          hub.lastTypingBroadcast.delete(throttleKey);
        }

        broadcastCommunityEvent(
          {
            type: "typing",
            userId: meta.viewer.id,
            userName: meta.viewer.name,
            role: meta.viewer.role,
            postId,
            active,
          },
          socket,
        );
      }
    } catch {
      /* ignore malformed frames */
    }
  });

  socket.on("close", () => {
    unregisterCommunitySocket(socket);
  });

  socket.on("error", () => {
    unregisterCommunitySocket(socket);
  });
}

export function unregisterCommunitySocket(socket: WebSocket): void {
  const hub = getHub();
  const meta = hub.metaBySocket.get(socket);
  if (!meta) return;

  hub.metaBySocket.delete(socket);
  const userSockets = hub.socketsByUser.get(meta.viewer.id);
  if (userSockets) {
    userSockets.delete(socket);
    if (userSockets.size === 0) {
      hub.socketsByUser.delete(meta.viewer.id);
      const prefix = `${meta.viewer.id}:`;
      for (const key of hub.lastTypingBroadcast.keys()) {
        if (key.startsWith(prefix)) hub.lastTypingBroadcast.delete(key);
      }
    }
  }
}
