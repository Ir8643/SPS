# SPS

A 3v3 first-person shooter that runs in the browser. Design doc: https://claude.ai/artifact/3WVEz52sJv2ZgVBxqiccxw

## Stack

| Piece | Tech | Where it runs |
| --- | --- | --- |
| Client | TypeScript, Three.js, Vite | Cloudflare (static assets on the Worker) |
| Match server | Cloudflare Durable Object, one per match, 60 Hz authoritative sim | Cloudflare |
| Shared code | Movement, tuning, network protocol | Client and server |
| Accounts, profiles, stats | Supabase (Auth + Postgres) | Supabase |

```
apps/client      Three.js game client
apps/server      Worker entry + Match Durable Object (wrangler.jsonc)
packages/shared  Code that runs on both sides
supabase/        Supabase config and SQL migrations
```

## Run it locally

Needs Node 22.19+ and pnpm (`corepack enable` or `npm i -g pnpm`).

```sh
pnpm install
pnpm dev          # builds the client, then serves everything at http://localhost:8787
```

Open two tabs at `http://localhost:8787/?match=test` to see each other move.
For fast client iteration run `pnpm --filter @sps/server dev` in one terminal and `pnpm dev:client` in another.

Checks: `pnpm typecheck`, `pnpm test`, `pnpm build`.

## CI / CD

`.github/workflows/ci-cd.yml`:

- **Every PR and push:** typecheck, test, build.
- **Push to `main`:** push Supabase migrations, then deploy the Worker (client + match server) to Cloudflare.

Deploy jobs skip with a warning until these are set in **Settings → Secrets and variables → Actions**:

| Name | Kind | Where to get it |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | Cloudflare dashboard → My Profile → API Tokens → "Edit Cloudflare Workers" template |
| `CLOUDFLARE_ACCOUNT_ID` | secret | Cloudflare dashboard → Workers & Pages → Account ID |
| `SUPABASE_ACCESS_TOKEN` | secret | supabase.com → Account → Access Tokens |
| `SUPABASE_PROJECT_ID` | secret | Supabase project → Settings → General → Project ID |
| `SUPABASE_DB_PASSWORD` | secret | The database password set when the project was created |
| `SUPABASE_SERVICE_ROLE_KEY` | secret | Supabase project → Settings → API → service_role key (server only, lets the game save match results) |

The Supabase URL and publishable key are public and live in `apps/server/wrangler.jsonc`.

Deploy jobs use a GitHub environment named `production`; add required reviewers there if you want a manual approval before each deploy.

## Playing

Open the site, pick a name, and hit **Quick play vs bots** for an instant 3v3, or **Create private match** and share the invite link. The host picks the mode (Team Deathmatch, Hotzone, Gun Game, Team Gun Game, Slipstream) and map (Yard, Terminal, Ridge, plus Outpost, Downtown and Scrapyard built from premade CC0 kits), and can fill empty slots with bots. Players have 150 health, so most rifles kill in about 0.33 to 0.39 seconds up close.

Characters, guns and the premade-kit maps use free CC0 art; see [CREDITS.md](CREDITS.md).

| Action | Key |
| --- | --- |
| Move | W A S D |
| Sprint / tactical sprint | Shift / double-tap Shift |
| Jump, mantle, wall-bounce | Space (into a ledge or wall) |
| Vault low cover | Sprint into it |
| Crouch / slide | C (slide while sprinting) |
| Fire / aim | Left / right mouse |
| Reload / melee | R / V or F |
| Swap weapon | 1, 2 or mouse wheel |
| Lethal / tactical (grenades, traps) | G / Q |
| Scoreboard / net debug | Tab / F3 |

**Scorestreaks** come from kills without dying: 4 gives a **Pulse Scan** (your team sees every enemy on the radar for 12 s) and 7 calls a **Mortar Barrage** (8 shells on enemy positions, with red warning rings first).

**Phones and tablets** (iPhone included) get a light graphics preset with adaptive resolution and touch controls automatically. On iPhone, Share then Add to Home Screen runs it full screen. Touch controls (or add `?touch` to the URL): drag on the left to move (push to the edge to sprint), drag on the right or from the fire button to look, and thumb buttons for fire, aim, jump, slide, reload, swap, melee and gear. Landscape works best.

Kills with a gun unlock **camos** for it (Olive Drab at 10 up to Gilded at 150, plus glowing finishes for career milestones). Your **profile** tracks career stats and XP in the browser, and finishing challenges unlocks **calling cards** that other players see in the lobby and when you take them out.

Settings has a fake-lag slider for testing how the netcode feels at high ping.

## Why Durable Objects and not Supabase Realtime for gameplay

Supabase Realtime is built for chat-style updates, not a 60 Hz simulation that must decide hits. A Durable Object gives each match one single-threaded server near the players. The tradeoff: Durable Objects speak WebSocket (TCP) only, so the WebTransport datagrams in the design doc are not available there. That is fine for a 3v3 prototype; if packet loss hurts feel later, the match server can move to a UDP-capable host without changing the client much.
