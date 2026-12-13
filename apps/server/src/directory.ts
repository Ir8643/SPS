/**
 * Match browser: one global Durable Object that listed matches report to every few seconds.
 * Entries that stop reporting drop out after STALE_MS, so a crashed match never lingers.
 */
export interface ListedMatch {
  code: string;
  mode: string;
  map: string;
  phase: string;
  humans: number;
  bots: number;
  host: string;
  /** Last report, ms since epoch. */
  at: number;
}

const STALE_MS = 15_000;
const CODE = /^[a-z0-9-]{1,32}$/;

export class Directory {
  private matches = new Map<string, ListedMatch>();

  constructor(_state: DurableObjectState, _env: unknown) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    for (const [k, m] of this.matches) if (now - m.at > STALE_MS) this.matches.delete(k);
    if (request.method === "POST" && url.pathname === "/report") {
      const m = (await request.json()) as Partial<ListedMatch>;
      if (typeof m.code !== "string" || !CODE.test(m.code)) return new Response("bad", { status: 400 });
      this.matches.set(m.code, {
        code: m.code, mode: String(m.mode ?? ""), map: String(m.map ?? ""), phase: String(m.phase ?? ""),
        humans: Number(m.humans) || 0, bots: Number(m.bots) || 0, host: String(m.host ?? "").slice(0, 16), at: now,
      });
      return new Response("ok");
    }
    if (request.method === "POST" && url.pathname === "/remove") {
      const { code } = (await request.json()) as { code?: string };
      if (code) this.matches.delete(code);
      return new Response("ok");
    }
    if (url.pathname === "/list") {
      const list = [...this.matches.values()].filter((m) => m.humans > 0).sort((a, b) => b.humans - a.humans || b.at - a.at).slice(0, 50);
      return Response.json(list.map(({ at: _at, ...m }) => m));
    }
    return new Response("not found", { status: 404 });
  }
}
