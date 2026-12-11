import { defineConfig } from "vite";

export default defineConfig({
  server: {
    // Forward match sockets to `wrangler dev` (port 8787) during client-only dev.
    proxy: { "/match": { target: "http://localhost:8787", ws: true } },
  },
});
