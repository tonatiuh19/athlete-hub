import type { Plugin } from "vite";
import http from "node:http";

const API_PORT = 8081;

/**
 * Vite restarts the dev server (re-running configureServer) whenever a file the
 * config imports changes — api/index.ts included. Keep the previous API server
 * across restarts so it can be closed before :8081 is bound again; otherwise
 * the new listen fails with EADDRINUSE and the whole dev server exits.
 */
const globalForApi = globalThis as typeof globalThis & {
  __tribooDevApiServer?: http.Server;
};

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

/** Dev-only: runs the Express API alongside the Vite dev server. */
export function expressPlugin(): Plugin {
  return {
    name: "express-plugin",
    apply: "serve",
    async configureServer() {
      const previous = globalForApi.__tribooDevApiServer;
      if (previous?.listening) await closeServer(previous);

      const { createServer } = await import("./api/index");
      const app = createServer();
      const server = http.createServer(app);
      globalForApi.__tribooDevApiServer = server;
      server.listen(API_PORT, () => {
        console.log(`✅ Express API → http://localhost:${API_PORT}`);
      });
    },
  };
}
