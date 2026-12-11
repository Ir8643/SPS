export { Match } from "./match.ts";

export interface Env {
  MATCH: DurableObjectNamespace;
  ASSETS: Fetcher;
}

const MATCH_ID = /^[a-z0-9-]{1,32}$/i;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }

    const m = url.pathname.match(/^\/match\/([^/]+)$/);
    if (m) {
      const id = decodeURIComponent(m[1] ?? "");
      if (!MATCH_ID.test(id)) return new Response("Bad match id", { status: 400 });
      return env.MATCH.get(env.MATCH.idFromName(id)).fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
