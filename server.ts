import { createServer } from "node:http";
import next from "next";
import { WebSocketServer } from "ws";
import { authenticateWsRequest, isAllowedWsOrigin } from "./backend/community/ws-auth.ts";
import { registerCommunitySocket } from "./backend/community/ws-hub.ts";

const dev = process.argv.includes("--dev");
const hostname = process.env.HOSTNAME || (dev ? "127.0.0.1" : "0.0.0.0");
const port = Number(process.env.PORT || 3000);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

const server = createServer((req, res) => {
  void handle(req, res);
});

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || `${hostname}:${port}`}`);
  if (url.pathname !== "/ws") {
    // Let Next.js handle /_next/webpack-hmr and any other upgrade paths.
    return;
  }

  if (!isAllowedWsOrigin(req)) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  void authenticateWsRequest(req)
    .then((viewer) => {
      if (!viewer) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        registerCommunitySocket(ws, viewer);
      });
    })
    .catch(() => {
      socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
      socket.destroy();
    });
});

server.listen(port, hostname, () => {
  console.log(`> Ready on http://${hostname}:${port} (WebSocket at /ws)`);
});
