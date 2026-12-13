import { Directory } from "./directory.ts";
import { Match, type Env } from "./match.ts";

export { Directory, Match };

const MATCH_ID = /^[a-z0-9-]{1,32}$/i;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") return Response.json({ ok: true });

    if (url.pathname === "/api/config") {
      // Public, browser-safe settings for the client.
      return Response.json({
        supabaseUrl: env.SUPABASE_URL ?? null,
        supabaseAnonKey: env.SUPABASE_ANON_KEY ?? null,
      });
    }

    if (url.pathname === "/api/lobbies" && request.method === "GET") {
      // Listed matches for the match browser and quick play.
      const res = await env.DIRECTORY.get(env.DIRECTORY.idFromName("global")).fetch("https://directory/list");
      return new Response(res.body, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }

    const m = url.pathname.match(/^\/match\/([^/]+)$/);
    if (m) {
      const id = decodeURIComponent(m[1] ?? "").toLowerCase();
      if (!MATCH_ID.test(id)) return new Response("Bad match id", { status: 400 });
      return env.MATCH.get(env.MATCH.idFromName(id)).fetch(new Request(`https://match/${id}`, request));
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
