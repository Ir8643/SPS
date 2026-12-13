import { aimSentry, type Sentry } from "./sentry.ts";
import { DurableObject } from "cloudflare:workers";
import {
  BARREL, GEAR, STREAKS, HOTZONE, hotzonePoints, zoneOwner, type ZoneState, STRONGHOLD, strongholdPoints, stepFlag, type FlagState, RELAY, newBeacons, stepBeacons, beaconHome, type BeaconState, DROP, dropsOn, droppable, nearestDrop, type AttachmentId, BREACH, breachSites, attackersIn, siteAt, isRoundMode, type BreachSite, perkMods, validPerks, LETHAL_IDS, TACTICAL_IDS, inZone, mapBarrels, pointOnBarrel, stepProjectile, throwFrom,
  type Barrel, type GearId, type KillSource, type Projectile, type SmokeCloud, type WorldState,
  GUN_GAME_LADDER, TIMES_OF_DAY, QUICK_CHAT, overdriveMods, type TimeOfDay, BOT_SKILLS, type BotSkill, isAttachment, withAttachment, encodeFrame, encodePlayers, MAPS, MAP_IDS, MAX_PLAYERS, MAX_REWIND, MELEE, MODES, MODE_IDS, ONESHOT, MUTATOR_IDS, gravityFor, speedFor, GEAR_REFILL, type Mutator, JUGG, modeLimits, MATCH_LENGTH_IDS, type MatchLength, SPRAY, sprayHit, PLAYER, maxHealthFor, PRIMARY_IDS, collidesAny, playerAabb, onGround, smokeBlocks, segmentHitsBox,
  SECONDARY_IDS, SNAPSHOT_EVERY, TICK_RATE, TICK_SECONDS,
  activeWeapon, damageAt, dist, eyeHeight, isTricking, lineOfSight, lookDir, newMoveState, newWeaponState,
  playerHeight, spreadOffset, stepMovement, stepWeapon, traceShot, weapon,
  type ClientMessage, type GameEvent, type GameMap, type LobbyState, type MapId, type MatchResult, type ModeId,
  WEAPONS, type NetPlayer, type Phase, type PlayerInput, type ServerMessage, type Target, type Vec3, type WeaponId,
} from "@sps/shared";
import { botName, botThink, newBrain } from "./bots.ts";
import { newPlayer, type Player } from "./player.ts";
import { saveMatch, verifyUser, type SupabaseEnv } from "./supabase.ts";

export interface Env extends SupabaseEnv {
  MATCH: DurableObjectNamespace;
  DIRECTORY: DurableObjectNamespace;
  ASSETS: Fetcher;
}

interface HistoryFrame {
  tick: number;
  targets: Map<string, Target>;
}

const COUNTDOWN = 3;
const END_SCREEN = 12;
/** The infected trade health for speed and a one-hit knife. */
const INFECTED_HP = 100;
/** Elimination: round length, break between rounds, and a respawn time that never comes inside a round. */
const ELIM_ROUND = 100;
const ELIM_BREAK = 4;
const ELIM_OUT = 9999;
/** Seconds a public lobby waits once two people are in it. */
const AUTO_START = 30;
/** Seconds without input before a public match removes someone. */
const IDLE_KICK = 90;
const HISTORY = Math.ceil(MAX_REWIND * TICK_RATE) + 4;
/** Movement speed multiplier while stunned. */
const STUN_SLOW = 0.55;

/** Authoritative match room. One instance per room code. */
export class Match extends DurableObject<Env> {
  private players = new Map<string, Player>();
  private code = "";
  private phase: Phase = "lobby";
  private mode: ModeId = "tdm";
  private tod: TimeOfDay = "default";
  private hardcore = false;
  private length: MatchLength = "normal";
  private mutator: Mutator = "none";
  /** Juggernaut mode: who carries it (null until the next kill decides). */
  private jugg: string | null = null;
  private isJugg(p: Player) { return this.mode === "juggernaut" && this.jugg === p.id; }
  /** Hand the Juggernaut to a player: full armour and the big gun. */
  private makeJugg(p: Player) {
    const old = this.jugg ? this.players.get(this.jugg) : undefined;
    if (old) old.level = 0;
    this.jugg = p.id;
    p.level = 1;
    if (p.alive) { this.equip(p); p.hp = JUGG.hp; }
    this.events.push({ e: "msg", text: `${p.name} is the Juggernaut` });
  }
  private limits() { return modeLimits(this.mode, this.length); }
  private botSkill: BotSkill = "normal";
  /** Shown in the match browser and offered to quick play. */
  private listed = false;
  /** Public lobbies start on their own so nobody waits on an idle host. */
  private autoStartAt = 0;
  private lastReport = 0;
  private mapId: MapId = "yard";
  private tick = 0;
  private phaseEndsAt = 0;
  private startedAt = 0;
  private startedWall = 0;
  private teamScore: [number, number] = [0, 0];
  /** Elimination: when the current round started, and when the break after a round ends (0 = in a round). */
  private roundStart = 0;
  private roundBreakUntil = 0;
  private roundsPlayed = 1;
  private events: GameEvent[] = [];
  private history: HistoryFrame[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private botCount = 0;
  private lastResult: MatchResult | null = null;
  private projectiles: Projectile[] = [];
  private nextProjectile = 1;
  private smokes: SmokeCloud[] = [];
  private barrels: Barrel[] = [];
  private barrelHp: number[] = [];
  private barrelDownUntil: number[] = [];

  private get map(): GameMap { return MAPS[this.mapId]; }
  private get now(): number { return this.tick / TICK_RATE; }
  private get teams(): boolean { return MODES[this.mode].teams; }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    this.code = new URL(request.url).pathname.split("/").pop() ?? "";
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    server.accept();

    const humans = [...this.players.values()].filter((p) => !p.bot).length;
    if (humans >= MAX_PLAYERS) {
      server.send(JSON.stringify({ t: "error", message: "This match is full (6 players)." } satisfies ServerMessage));
      server.close(1013, "full");
      return new Response(null, { status: 101, webSocket: client });
    }
    // Make room by removing a bot if needed.
    if (this.players.size >= MAX_PLAYERS) {
      const bot = [...this.players.values()].reverse().find((p) => p.bot);
      if (bot) this.players.delete(bot.id);
    }

    let player: Player | null = null;
    server.addEventListener("message", (ev) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer)) as ClientMessage;
      } catch { return; }
      if (!player) {
        if (msg.t !== "hello") return;
        player = this.join(server, msg.name);
        if (typeof msg.card === "string" && /^[a-z]{1,16}$/.test(msg.card)) { player.card = msg.card; this.broadcastLobby(); }
        if (msg.token) void this.attachUser(player, msg.token);
        return;
      }
      this.onMessage(player, msg);
    });
    const leave = () => { if (player) this.leave(player.id); };
    server.addEventListener("close", leave);
    server.addEventListener("error", leave);
    this.timer ??= setInterval(() => this.step(), 1000 / TICK_RATE);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------------------------------------------------------------- lobby

  private join(ws: WebSocket, rawName: string): Player {
    const id = crypto.randomUUID().slice(0, 8);
    const name = (rawName || "Player").replace(/[^\p{L}\p{N} _\-.]/gu, "").slice(0, 16) || "Player";
    const p = newPlayer(id, name, this.smallerTeam(), ws, null, this.now);
    p.slot = this.freeSlot();
    this.players.set(id, p);
    this.emptyAt = 0;
    this.send(p, { t: "welcome", id, tick: this.tick, lobby: this.lobbyState() });
    if (this.phase === "playing" || this.phase === "countdown") {
      // Late joiners in One Shot get a single life.
      if (this.mode === "oneshot") p.level = 1;
      this.equip(p);
      this.spawn(p);
      this.send(p, { t: "start", tick: this.tick, mode: this.mode, map: this.mapId });
      this.events.push({ e: "msg", text: `${p.name} joined` });
    }
    this.broadcastLobby();
    return p;
  }

  private async attachUser(p: Player, token: string) {
    const user = await verifyUser(this.env, token);
    if (user) p.userId = user;
  }

  private leave(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    if (this.jugg === id) this.jugg = null;
    if (this.phase === "playing") this.events.push({ e: "msg", text: `${p.name} left` });
    const humans = [...this.players.values()].filter((x) => !x.bot);
    if (humans.length === 0) {
      // Mid-match, hold the match a little so a dropped player can reconnect.
      if (this.phase === "playing" || this.phase === "countdown") { this.emptyAt = this.now; return; }
      this.wipe();
      return;
    }
    this.broadcastLobby();
  }

  /** Seconds-clock time the last human left a running match, or 0. */
  private emptyAt = 0;
  private wipe() {
    this.emptyAt = 0;
    this.unlist();
    this.listed = false;
    this.players.clear();
    this.phase = "lobby";
    this.botCount = 0;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private isHost(p: Player): boolean {
    const humans = [...this.players.values()].filter((x) => !x.bot).sort((a, b) => a.joinedAt - b.joinedAt);
    return humans[0]?.id === p.id;
  }

  private smallerTeam(): number {
    let a = 0, b = 0;
    for (const p of this.players.values()) p.team === 0 ? a++ : b++;
    return a <= b ? 0 : 1;
  }

  private voteOptions: MapId[] = [];
  private votes = new Map<string, MapId>();

  /** Offer three maps for the next match: two new ones plus a replay of this one. */
  private openVote() {
    const others = MAP_IDS.filter((m) => m !== this.mapId && (this.mode !== "parkour" || MAPS[m].course)).sort(() => Math.random() - 0.5);
    this.voteOptions = [...others.slice(0, 2), this.mapId];
    this.votes.clear();
    // Bots vote too, a moment later, so the counts move.
    setTimeout(() => {
      if (this.phase !== "ended") return;
      for (const b of this.players.values()) if (b.bot && Math.random() < 0.7) this.votes.set(b.id, this.voteOptions[Math.floor(Math.random() * this.voteOptions.length)]!);
      this.broadcastLobby();
    }, 2500);
  }

  private tallyVote() {
    if (!this.voteOptions.length) return;
    const counts = this.voteOptions.map((m) => [...this.votes.values()].filter((v) => v === m).length);
    const top = Math.max(...counts);
    if (top > 0) {
      const best = this.voteOptions.filter((_, i) => counts[i] === top);
      this.mapId = best[Math.floor(Math.random() * best.length)]!;
    }
    this.voteOptions = [];
    this.votes.clear();
  }

  private lobbyState(): LobbyState {
    const players = [...this.players.values()].map((p) => ({
      id: p.id, slot: p.slot, name: p.name, team: p.team, ready: p.ready, bot: !!p.bot, host: this.isHost(p), card: p.card,
    }));
    const timer = this.phase === "countdown" || this.phase === "ended" ? Math.max(0, this.phaseEndsAt - this.now) : 0;
    const vote = this.phase === "ended" && this.voteOptions.length
      ? { options: this.voteOptions, counts: this.voteOptions.map((m) => [...this.votes.values()].filter((v) => v === m).length) }
      : undefined;
    return { code: this.code, phase: this.phase, mode: this.mode, map: this.mapId, players, timer, vote, tod: this.tod, bots: this.botSkill, listed: this.listed, hardcore: this.hardcore || undefined, length: this.length === "normal" ? undefined : this.length, mutator: this.mutator === "none" ? undefined : this.mutator, autoStart: this.autoStartAt ? Math.max(0, this.autoStartAt - this.now) : undefined };
  }

  private broadcastLobby() {
    const lobby = this.lobbyState();
    for (const p of this.players.values()) this.send(p, { t: "lobby", lobby });
  }

  private onMessage(p: Player, msg: ClientMessage) {
    switch (msg.t) {
      case "inputs":
        for (const input of msg.inputs.slice(0, 30)) {
          if (input.seq > (p.inputs.at(-1)?.seq ?? p.ack)) p.inputs.push(sanitize(input));
        }
        if (p.inputs.length > 30) p.inputs.splice(0, p.inputs.length - 30);
        break;
      case "loadout":
        if (PRIMARY_IDS.includes(msg.primary) && SECONDARY_IDS.includes(msg.secondary)) {
          p.loadout = [msg.primary, msg.secondary];
          if (msg.lethal && LETHAL_IDS.includes(msg.lethal)) p.lethal = msg.lethal;
          if (msg.tactical && TACTICAL_IDS.includes(msg.tactical)) p.tactical = msg.tactical;
          if (Array.isArray(msg.att)) p.att = [isAttachment(msg.att[0]) ? msg.att[0] : null, isAttachment(msg.att[1]) ? msg.att[1] : null];
          if (Array.isArray(msg.perks)) { p.perks = validPerks(msg.perks.map(String)); p.mods = perkMods(p.perks); }
          if (this.phase === "lobby" || !p.alive) this.equip(p);
        }
        break;
      case "team":
        if (this.phase === "lobby" && (msg.team === 0 || msg.team === 1)) { p.team = msg.team; this.broadcastLobby(); }
        break;
      case "ready":
        p.ready = !!msg.ready;
        this.broadcastLobby();
        break;
      case "config":
        if (!this.isHost(p) || this.phase !== "lobby") return;
        if (msg.mode && MODE_IDS.includes(msg.mode)) this.mode = msg.mode;
        if (msg.map && MAP_IDS.includes(msg.map)) this.mapId = msg.map;
        if (msg.tod && TIMES_OF_DAY.includes(msg.tod)) this.tod = msg.tod;
        if (msg.bots && BOT_SKILLS.includes(msg.bots)) this.botSkill = msg.bots;
        if (typeof msg.hardcore === "boolean") this.hardcore = msg.hardcore;
        if (msg.length && MATCH_LENGTH_IDS.includes(msg.length)) this.length = msg.length;
        if (msg.mutator && MUTATOR_IDS.includes(msg.mutator)) this.mutator = msg.mutator;
        // Parkour needs a map with a course.
        if (this.mode === "parkour" && !this.map.course) this.mapId = MAP_IDS.find((id) => MAPS[id].course) ?? this.mapId;
        if (typeof msg.listed === "boolean" && msg.listed !== this.listed) {
          this.listed = msg.listed;
          if (!this.listed) this.unlist();
          this.lastReport = 0;
        }
        this.broadcastLobby();
        break;
      case "start":
        if (this.isHost(p) && this.phase === "lobby") this.startCountdown();
        break;
      case "vote":
        if (this.phase !== "ended" || !this.voteOptions.includes(msg.map)) return;
        this.votes.set(p.id, msg.map);
        this.broadcastLobby();
        break;
      case "mark": {
        // One ping a second per player, inside the arena, only while alive in a match.
        if (this.phase !== "playing" || !MODES[this.mode].teams || !p.alive || this.now - p.lastMarkAt < 1) return;
        const [x, y, z] = Array.isArray(msg.at) ? msg.at.map(Number) : [];
        const h = this.map.half + 2;
        if (![x, y, z].every((v) => Number.isFinite(v)) || Math.abs(x!) > h || Math.abs(z!) > h || y! < -5 || y! > 60) return;
        p.lastMarkAt = this.now;
        this.events.push({ e: "mark", by: p.id, team: p.team, at: { x: x!, y: y!, z: z! }, enemy: msg.enemy === true });
        break;
      }
      case "say": {
        const line = Number(msg.line);
        if (this.phase !== "playing") return;
        if (!Number.isInteger(line) || line < 0 || line >= QUICK_CHAT.length || this.now - p.lastSayAt < 1.5) return;
        p.lastSayAt = this.now;
        this.events.push({ e: "say", by: p.id, team: p.team, line });
        break;
      }
      case "restart":
        if (this.mode === "parkour" && this.phase === "playing") this.spawn(p);
        break;
      case "trial": {
        const ms = Number(msg.ms);
        if (this.mode !== "parkour" || this.phase !== "playing" || !Number.isFinite(ms) || ms < 5000 || ms > 3_600_000 || this.now - p.lastTrialAt < 3) return;
        p.lastTrialAt = this.now;
        // Score holds the best time in tenths of a second.
        const tenths = Math.round(ms / 100);
        const best = p.score === 0 || tenths < p.score;
        if (best) p.score = tenths;
        p.kills++;
        this.events.push({ e: "msg", text: `${p.name} ran the course in ${(ms / 1000).toFixed(2)} s${best && p.kills > 1 ? " (new best)" : ""}` });
        break;
      }
      case "pickup":
        this.pickup(p);
        break;
      case "act":
        p.acting = !!msg.on;
        break;
      case "spray": {
        if (this.phase !== "playing" || !p.alive || this.now - p.lastSprayAt < SPRAY.cooldown) return;
        const eye: Vec3 = { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move), z: p.move.pos.z };
        const hit = sprayHit(eye, lookDir(p.lastInput.yaw, p.lastInput.pitch), this.map.boxes);
        if (!hit) return;
        p.lastSprayAt = this.now;
        this.events.push({ e: "spray", by: p.id, at: hit.at, n: hit.n, card: p.card });
        break;
      }
      case "addBot":
        if (this.isHost(p) && this.players.size < MAX_PLAYERS && this.mode !== "parkour") {
          const id = `bot${++this.botCount}`;
          const bot = newPlayer(id, botName(this.botCount - 1), this.smallerTeam(), null, newBrain(this.botCount * 31), this.now);
          const prim = PRIMARY_IDS[(this.botCount * 5) % PRIMARY_IDS.length] ?? "vanta";
          bot.card = ["rookie", "tide", "blade", "demo", "marksman"][this.botCount % 5]!;
          bot.loadout = [prim === "longbow" || prim === "quill" ? "vanta" : prim, "hammer"];
          // Every third bot carries a grapple hook.
          if (this.botCount % 3 === 0) bot.tactical = "grapple";
          bot.slot = this.freeSlot();
          this.players.set(id, bot);
          if (this.phase === "playing") { if (this.mode === "oneshot") bot.level = 1; this.equip(bot); this.spawn(bot); }
          this.broadcastLobby();
        }
        break;
      case "removeBot": {
        if (!this.isHost(p)) return;
        const bot = [...this.players.values()].reverse().find((x) => x.bot);
        if (bot) { this.players.delete(bot.id); if (this.jugg === bot.id) this.jugg = null; this.broadcastLobby(); }
        break;
      }
      case "ping":
        this.send(p, { t: "pong", c: msg.c });
        if (typeof msg.rtt === "number") p.ping = Math.round(Math.max(0, Math.min(9999, msg.rtt)));
        break;
    }
  }

  // ---------------------------------------------------------------- match flow

  private startCountdown() {
    this.phase = "countdown";
    this.phaseEndsAt = this.now + COUNTDOWN;
    this.teamScore = [0, 0];
    this.roundStart = this.now + COUNTDOWN;
    this.roundBreakUntil = 0;
    this.roundsPlayed = 1;
    this.events = [];
    this.history = [];
    this.resetWorld();
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.score = 0; p.level = this.mode === "oneshot" ? ONESHOT.lives : 0; p.inputs = [];
      if (this.mode === "infected") { p.lobbyTeam = p.team; p.team = 0; }
    }
    // Parkour is a race against the clock: no bots.
    if (this.mode === "parkour") for (const [id, b] of this.players) if (b.bot) this.players.delete(id);
    if (this.mode === "juggernaut") {
      const list = [...this.players.values()];
      const first = list[Math.floor(Math.random() * list.length)];
      this.jugg = first?.id ?? null;
      if (first) first.level = 1;
    }
    if (this.mode === "infected") {
      const list = [...this.players.values()];
      const first = list[Math.floor(Math.random() * list.length)];
      if (first) first.team = 1;
    }
    for (const p of this.players.values()) {
      this.equip(p);
      this.spawn(p);
    }
    for (const p of this.players.values()) this.send(p, { t: "start", tick: this.tick, mode: this.mode, map: this.mapId });
    this.broadcastLobby();
  }

  private pulses: Array<{ team: number; owner: string; until: number }> = [];
  private mortars: Array<{ at: Vec3; time: number; owner: Player }> = [];
  private sentries: Sentry[] = [];
  private sentrySeq = 0;

  private zonePoints: Array<{ x: number; z: number }> = [];
  private zoneIdx = 0;
  private zoneMovesAt = 0;
  private zoneAcc = 0;
  private zoneOwnerNow = -1;

  private drops: Array<{ id: number; w: WeaponId; att: AttachmentId | null; ammo: number; reserve: number; p: [number, number, number]; until: number }> = [];
  private dropSeq = 0;

  /** Leave a gun on the floor where p stands. */
  private dropGun(p: Player, slot: number) {
    const ws = p.weapon, w = ws.loadout[slot];
    if (!w || !droppable(w) || !dropsOn(this.mode, this.mutator)) return;
    if (ws.ammo[slot]! + ws.reserve[slot]! <= 0) return;
    const r = (n: number) => Math.round(n * 100) / 100;
    this.drops.push({ id: ++this.dropSeq, w, att: ws.att?.[slot] ?? null, ammo: ws.ammo[slot]!, reserve: ws.reserve[slot]!, p: [r(p.move.pos.x), r(p.move.pos.y), r(p.move.pos.z)], until: this.now + DROP.life });
    while (this.drops.length > DROP.max) this.drops.shift();
  }

  /** A bot running dry: its gun has less than one and a half magazines left in total. */
  private botLow(p: Player) {
    const ws = p.weapon, s = ws.slot, w = ws.loadout[s];
    return !!w && droppable(w) && ws.ammo[s]! + ws.reserve[s]! < withAttachment(weapon(w), ws.att?.[s]).mag * 1.5;
  }

  /** Bots low on ammo walk to a dropped gun nearby (15 m) when nobody is shooting at them. */
  private botDropGoal(p: Player): Vec3 | null {
    if (!this.drops.length || !p.alive || p.bot?.targetId || !this.botLow(p)) return null;
    const d = nearestDrop(this.drops, p.move.pos, 15);
    return d ? { x: d.p[0], y: d.p[1], z: d.p[2], precise: true } as Vec3 : null;
  }

  /** ...and pick it up once they're standing on it. */
  private botScavenge(p: Player) {
    if (this.drops.length && p.alive && this.botLow(p) && nearestDrop(this.drops, p.move.pos)) this.pickup(p);
  }

  /** Swap the gun in hand for the nearest one on the floor; the same gun just tops up ammo. */
  private pickup(p: Player) {
    if (this.phase !== "playing" || !p.alive) return;
    const d = nearestDrop(this.drops, p.move.pos);
    if (!d) return;
    const ws = p.weapon, slot = ws.slot;
    if (!droppable(ws.loadout[slot]!)) return;
    this.drops = this.drops.filter((x) => x !== d);
    if (ws.loadout[slot] === d.w) {
      ws.reserve[slot] = ws.reserve[slot]! + d.ammo + d.reserve;
    } else {
      this.dropGun(p, slot);
      ws.loadout[slot] = d.w;
      ws.ammo[slot] = d.ammo;
      ws.reserve[slot] = d.reserve;
      if (ws.att) ws.att[slot] = d.att;
      ws.reload = 0;
      ws.swap = 0.35;
      ws.shotIndex = 0;
      ws.burstLeft = 0;
    }
    this.events.push({ e: "pickup", by: p.id, w: d.w });
  }

  private flags: FlagState[] = [];
  private flagAcc = 0;
  private beacons: BeaconState[] = [];

  private resetWorld() {
    this.flags = this.mode === "strongholds" ? strongholdPoints(this.map).map((p) => ({ ...p, r: STRONGHOLD.radius, owner: -1, prog: 0, contested: false })) : [];
    this.flagAcc = 0;
    this.beacons = this.mode === "relay" ? newBeacons(this.map) : [];
    this.drops = [];
    this.bomb = null;
    this.bombDefused = false;
    this.bombBlown = false;
    this.sites = this.mode === "breach" ? breachSites(this.map) : [];
    for (const p of this.players.values()) { p.actT = 0; p.acting = false; }
    this.zonePoints = this.mode === "hotzone" ? hotzonePoints(this.map) : [];
    this.zoneIdx = 0;
    this.zoneMovesAt = 0;
    this.zoneAcc = 0;
    this.zoneOwnerNow = -1;
    this.pulses = [];
    this.mortars = [];
    this.sentries = [];
    this.projectiles = [];
    this.cores = [];
    this.smokes = [];
    this.barrels = mapBarrels(this.map);
    this.barrelHp = this.barrels.map(() => BARREL.hp);
    this.barrelDownUntil = this.barrels.map(() => 0);
  }

  private ladderWeapon(p: Player): WeaponId {
    const level = this.mode === "teamgungame" ? this.teamScore[p.team as 0 | 1] : p.level;
    return GUN_GAME_LADDER[Math.min(level, GUN_GAME_LADDER.length - 1)] ?? "knife";
  }

  /** Give a player their weapons for the current mode. */
  private equip(p: Player) {
    if (this.mode === "gungame" || this.mode === "teamgungame") {
      const w = this.ladderWeapon(p);
      p.weapon = newWeaponState([w, "knife"]);
    } else if (this.mode === "infected" && p.team === 1) {
      p.weapon = newWeaponState(["knife", "knife"]);
    } else if (this.isJugg(p)) {
      p.weapon = newWeaponState([JUGG.weapon, "knife"]);
    } else if (this.mode === "oneshot") {
      // One round in the gun, nothing in reserve: kills earn more.
      p.weapon = newWeaponState([ONESHOT.weapon, ONESHOT.knife]);
      p.weapon.ammo = [1, 0];
      p.weapon.reserve = [0, 0];
    } else if (this.mutator === "snipers") {
      p.weapon = newWeaponState([weapon(p.loadout[0]).cls === "sniper" ? p.loadout[0] : "longbow", "knife"]);
    } else if (this.mutator === "pistols") {
      p.weapon = newWeaponState([weapon(p.loadout[1]).cls === "pistol" ? p.loadout[1] : "hammer", "knife"]);
    } else {
      p.weapon = newWeaponState(p.loadout, p.att);
    }
  }

  private spawn(p: Player) {
    const enemies = [...this.players.values()].filter((o) => o !== p && o.alive && (!this.teams || o.team !== p.team));
    const pool = this.teams ? this.map.spawns[p.team] ?? [] : this.map.spawns.flat();
    let best: Vec3 = pool[0] ?? { x: 0, y: 0, z: 0 };
    let bestScore = -Infinity;
    for (const s of pool) {
      const occupied = [...this.players.values()].some((o) => o !== p && o.alive && dist(o.move.pos, s) < 1.2);
      const minD = enemies.length ? Math.min(...enemies.map((e) => dist(e.move.pos, s))) : 50;
      // Avoid spawning in an enemy's sight line (counts up to 45 m).
      const eye = { x: s.x, y: s.y + 1.5, z: s.z };
      const seen = enemies.filter((e) => dist(e.move.pos, s) < 45 && lineOfSight({ x: e.move.pos.x, y: e.move.pos.y + 1.5, z: e.move.pos.z }, eye, this.map.boxes)).length;
      const score = Math.min(minD, 40) - seen * 25 - (occupied ? 100 : 0) + Math.random() * 4;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    const course = this.mode === "parkour" ? this.map.course : undefined;
    if (course) best = { ...course[0]!, x: course[0]!.x + (Math.random() - 0.5) * 1.5 };
    p.move = newMoveState(best);
    // Face the middle of the map, or the first ring.
    const yaw = course ? Math.atan2(-(course[1]!.x - best.x), -(course[1]!.z - best.z)) : Math.atan2(best.x, best.z);
    p.lastInput = { ...p.lastInput, yaw, pitch: 0 };
    p.move.pos.y += 0.01;
    p.hp = maxHealthFor(this.hardcore);
    p.alive = true;
    p.streak = 0;
    p.lethalN = 1 + p.mods.extraGear;
    p.tacticalN = 2 + p.mods.extraGear;
    p.stunUntil = 0;
    p.protectedUntil = this.now + PLAYER.spawnProtection;
    const keepLevel = p.weapon;
    this.equip(p);
    // The infected carry only a knife and a tactical.
    if (this.mode === "infected" && p.team === 1) { p.lethalN = 0; p.hp = INFECTED_HP; }
    if (this.mode === "oneshot" || this.mode === "parkour") { p.lethalN = 0; p.tacticalN = 0; }
    if (this.isJugg(p)) p.hp = JUGG.hp;
    p.weapon.reserve = p.weapon.reserve.map((r) => Math.round(r * p.mods.reserveMult)) as [number, number];
    void keepLevel;
  }

  private endMatch() {
    this.phase = "ended";
    this.phaseEndsAt = this.now + END_SCREEN;
    this.openVote();
    const list = [...this.players.values()];
    let winnerTeam: number | null = null;
    let winnerId: string | null = null;
    if (this.mode === "parkour") winnerId = [...list].filter((p) => p.score > 0).sort((a, b) => a.score - b.score)[0]?.id ?? null;
    else if (this.mode === "oneshot") winnerId = [...list].sort((a, b) => b.level - a.level || b.score - a.score || b.kills - a.kills)[0]?.id ?? null;
    else if (this.mode === "infected") winnerTeam = list.some((p) => p.team === 0) ? 0 : 1;
    else if (this.teams) winnerTeam = this.teamScore[0] === this.teamScore[1] ? null : this.teamScore[0] > this.teamScore[1] ? 0 : 1;
    else winnerId = [...list].sort((a, b) => b.score - a.score || b.kills - a.kills)[0]?.id ?? null;
    const result: MatchResult = {
      winnerTeam, winnerId,
      players: list.map((p) => ({ id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, score: p.score })),
    };
    this.lastResult = result;
    for (const p of list) this.send(p, { t: "end", result });
    for (const p of list) if (p.lobbyTeam !== undefined) { p.team = p.lobbyTeam; p.lobbyTeam = undefined; }
    this.broadcastLobby();
    void saveMatch(this.env, {
      code: this.code, mode: this.mode, map: this.mapId, winnerTeam, startedAt: this.startedWall,
      players: list.map((p) => ({ userId: p.userId, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, score: p.score })),
    });
  }

  // ---------------------------------------------------------------- simulation

  private step() {
    this.tick++;
    const now = this.now;
    // Nobody came back in time: close the match.
    if (this.emptyAt && now - this.emptyAt > 20 && ![...this.players.values()].some((x) => !x.bot)) { this.wipe(); return; }

    if (this.phase === "countdown" && now >= this.phaseEndsAt) {
      this.phase = "playing";
      this.startedAt = now;
      this.startedWall = Date.now();
      this.broadcastLobby();
    }
    if (this.phase === "ended" && now >= this.phaseEndsAt) {
      this.phase = "lobby";
      this.tallyVote();
      for (const p of this.players.values()) { p.alive = false; p.ready = !!p.bot; }
      this.broadcastLobby();
    }

    if (this.phase === "playing" && this.listed && this.tick % 60 === 0) this.kickIdle(now);
    if (this.phase === "lobby" && this.listed) this.stepAutoStart(now);
    else this.autoStartAt = 0;

    const active = this.phase === "playing" || this.phase === "countdown";
    const frozen = this.phase === "countdown";
    const list = [...this.players.values()];

    for (const p of list) {
      if (!active) { p.inputs = []; continue; }
      if (!p.alive && now >= p.respawnAt && this.phase === "playing" && !isRoundMode(this.mode)) this.spawn(p);

      let batch: PlayerInput[];
      if (p.bot) {
        this.botScavenge(p);
        batch = [botThink(p, p.bot, list, this.map, this.tick, this.teams, this.smokes, this.botDropGoal(p) ?? (this.mode === "harvest" ? this.nearestCore(p) : this.mode === "strongholds" ? this.flagGoal(p) : this.mode === "relay" ? this.relayGoal(p) : this.mode === "breach" ? this.breachGoal(p) : this.objective()), this.mode === "range", this.botSkill, this.mutator === "headshots")];
      }
      else {
        // Process queued inputs; catch up a little if the queue is long.
        const n = p.inputs.length > 6 ? 3 : 1;
        batch = p.inputs.splice(0, n);
      }
      for (const input of batch) this.simulate(p, input, frozen);

      const maxHp = this.mode === "infected" && p.team === 1 ? INFECTED_HP : this.isJugg(p) ? JUGG.hp : PLAYER.maxHealth;
      const pm = this.modsOf(p);
      if (p.alive && !this.hardcore && now - p.lastDamageAt > pm.regenDelay && p.hp < maxHp) {
        p.hp = Math.min(maxHp, p.hp + pm.regenRate * TICK_SECONDS);
      }
    }

    if (active) this.stepWorld(frozen);

    // History for lag compensation.
    const targets = new Map<string, Target>();
    for (const p of list) if (p.alive) targets.set(p.id, { id: p.id, pos: { ...p.move.pos }, height: playerHeight(p.move) });
    this.history.push({ tick: this.tick, targets });
    if (this.history.length > HISTORY) this.history.shift();

    if (this.phase === "playing") {
      const info = this.limits();
      const elapsed = now - this.startedAt;
      const top = this.teams ? Math.max(...this.teamScore) : Math.max(0, ...list.map((p) => p.score));
      if (this.mode === "parkour") {
        if (elapsed >= info.timeLimit) this.endMatch();
      } else if (this.mode === "oneshot") {
        if (elapsed >= info.timeLimit || (list.length > 1 && list.filter((p) => p.level > 0).length <= 1)) this.endMatch();
      } else if (this.mode === "infected" ? elapsed >= info.timeLimit || !list.some((p) => p.team === 0) : top >= info.scoreLimit || elapsed >= info.timeLimit) this.endMatch();
    }

    if (this.tick % SNAPSHOT_EVERY === 0) this.snapshot();
    if (this.listed && now - this.lastReport > 4) { this.lastReport = now; this.report(); }
  }

  private simulate(p: Player, input: PlayerInput, frozen: boolean) {
    // Anything a person does counts as activity, for the idle kick in public matches.
    // Compare look against the last look the client sent: respawns reset lastInput's yaw on the server.
    if (!p.bot) {
      const look = input.yaw * 1000 + input.pitch;
      if (input.forward || input.right || input.fire || input.jump || look !== p.lastLook) p.activeAt = this.now;
      p.lastLook = look;
    }
    p.lastInput = input;
    p.ack = input.seq;
    const w = activeWeapon(p.weapon);
    const canMove = p.alive && !frozen;
    const mods = this.modsOf(p);
    const stunned = p.stunUntil > this.now;
    const grapple = p.tactical === "grapple" && canMove && p.tacticalN > 0 && input.tactical && !p.prevTactical;
    const hadHook = !!p.move.hook;
    p.move = stepMovement(p.move, input, TICK_SECONDS, {
      grapple,
      gravityMult: gravityFor(this.mutator),
      boxes: this.map.boxes, pads: this.map.pads, zips: this.map.zips, speedMult: speedFor(this.mutator) * w.moveMult * mods.speedMult * (stunned ? STUN_SLOW : 1) * (this.mode === "infected" && p.team === 1 ? 1.08 : 1) * (this.isJugg(p) ? JUGG.speed : 1), ads: p.weapon.ads > 0.5, canMove,
    });
    if (canMove) {
      if (input.lethal && !p.prevLethal && p.lethalN > 0) { p.lethalN--; this.throwGear(p, input, p.lethal); }
      if (p.tactical === "grapple") {
        // Only a hook that bites uses a charge.
        if (grapple && !hadHook && p.move.hook) { p.tacticalN--; this.events.push({ e: "hook", by: p.id, at: { ...p.move.hook } }); }
      } else if (input.tactical && !p.prevTactical && p.tacticalN > 0) { p.tacticalN--; this.throwGear(p, input, p.tactical); }
    }
    p.prevLethal = input.lethal;
    p.prevTactical = input.tactical;
    const res = stepWeapon(p.weapon, input, TICK_SECONDS, p.move.sprinting, canMove && p.move.mantle < 0, mods);
    if (res.shots > 0) {
      p.protectedUntil = 0;
      for (const idx of res.shotIndices) this.fire(p, input, idx);
    }
    if (res.melee) { p.protectedUntil = 0; this.melee(p, input); }
  }

  private rewound(viewTick: number, exclude: Player): Target[] {
    const maxBack = Math.ceil(MAX_REWIND * TICK_RATE);
    const want = Math.max(this.tick - maxBack, Math.min(this.tick, Math.round(viewTick)));
    let frame = this.history.at(-1);
    for (const h of this.history) if (h.tick <= want) frame = h;
    const out: Target[] = [];
    for (const p of this.players.values()) {
      if (p === exclude || !p.alive) continue;
      if (this.teams && p.team === exclude.team) continue;
      out.push(frame?.targets.get(p.id) ?? { id: p.id, pos: p.move.pos, height: playerHeight(p.move) });
    }
    return out;
  }

  private fire(p: Player, input: PlayerInput, shotIndex: number) {
    const w = activeWeapon(p.weapon);
    p.lastShotAt = this.now;
    const eye: Vec3 = { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move), z: p.move.pos.z };
    const moving = Math.hypot(p.move.vel.x, p.move.vel.z) > 1;
    const targets = this.rewound(input.viewTick, p);
    const pellets = w.pellets ?? 1;
    const seed = input.seq * 16 + shotIndex;
    const damage = new Map<string, { dmg: number; head: boolean; zone: string }>();
    let tracerTo: Vec3 | null = null;
    for (let i = 0; i < pellets; i++) {
      const [dy, dp] = spreadOffset(w, p.weapon.ads, seed, i, moving, p.mods.hipSpreadMult);
      const dir = lookDir(input.yaw + dy, input.pitch + dp);
      const hit = traceShot(eye, dir, targets, this.map.boxes, 250);
      tracerTo ??= hit.point;
      if (!hit.id && !w.splash) this.shootBarrel(p, hit.point, damageAt(w, hit.distance));
      if (w.splash) {
        this.explode(p, hit.point, w.splash, w.damage[0], w.id);
        break;
      }
      if (!hit.id || !hit.zone) continue;
      const mult = hit.zone === "head" ? w.headMult : hit.zone === "legs" ? 0.9 : 1;
      const dmg = damageAt(w, hit.distance) * mult;
      const cur = damage.get(hit.id) ?? { dmg: 0, head: false, zone: hit.zone };
      cur.dmg += dmg;
      cur.head ||= hit.zone === "head";
      damage.set(hit.id, cur);
    }
    this.events.push({ e: "shot", by: p.id, from: eye, to: tracerTo ?? eye, weapon: w.id });
    for (const [id, d] of damage) {
      const victim = this.players.get(id);
      if (victim) this.damage(p, victim, d.dmg, d.head ? "head" : d.zone, w.id);
    }
  }

  private explode(p: Player, at: Vec3, radius: number, maxDmg: number, wid: KillSource) {
    this.events.push({ e: "boom", at, size: radius / 4 });
    // Explosions wreck enemy sentries (and your own).
    const before = this.sentries.length;
    this.sentries = this.sentries.filter((s) => !(dist({ x: s.pos.x, y: s.pos.y + 0.6, z: s.pos.z }, at) < radius * 0.8 && (s.ownerId === p.id || !this.teams || s.team !== p.team)));
    if (this.sentries.length < before) this.events.push({ e: "msg", text: `${p.name} destroyed a Sentry` });
    // Chain reactions.
    this.barrels.forEach((b, i) => { if (dist(b.center, at) < radius * 0.8) this.shootBarrel(p, b.center, BARREL.hp); void i; });
    for (const v of this.players.values()) {
      if (!v.alive) continue;
      if (this.teams && v.team === p.team && v !== p) continue;
      const c = { x: v.move.pos.x, y: v.move.pos.y + 0.9, z: v.move.pos.z };
      const d = dist(c, at);
      if (d > radius || !lineOfSight(at, c, this.map.boxes)) continue;
      const dmg = maxDmg * (1 - d / radius) * (v === p ? 0.5 : 1);
      this.damage(p, v, dmg, "chest", wid);
    }
  }

  private melee(p: Player, input: PlayerInput) {
    this.events.push({ e: "melee", by: p.id });
    const knife = activeWeapon(p.weapon).id === "knife";
    const eye: Vec3 = { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move), z: p.move.pos.z };
    const f = lookDir(input.yaw, 0);
    let best: Player | null = null;
    // The knife lunges further than a rifle butt.
    let bestD = MELEE.range + PLAYER.radius + (knife ? 0.7 : 0);
    for (const t of this.rewound(input.viewTick, p)) {
      const dx = t.pos.x - eye.x, dz = t.pos.z - eye.z;
      const d = Math.hypot(dx, dz);
      const dy = t.pos.y - p.move.pos.y;
      if (d > bestD || Math.abs(dy) > 1.5) continue;
      if (d > 0.3 && (dx * f.x + dz * f.z) / d < 0.5) continue;
      const v = this.players.get(t.id);
      if (v) { best = v; bestD = d; }
    }
    if (!best) return;
    // Hits from behind always kill; a gun butt to the front takes two.
    const vf = lookDir(best.lastInput.yaw, 0);
    const toVictim = { x: best.move.pos.x - p.move.pos.x, z: best.move.pos.z - p.move.pos.z };
    const behind = vf.x * toVictim.x + vf.z * toVictim.z > 0;
    const dmg = knife || behind ? MELEE.damage : MELEE.damage * 0.67;
    if (!knife) p.move.vel = { x: p.move.vel.x * 0.5, y: p.move.vel.y, z: p.move.vel.z * 0.5 };
    this.damage(p, best, dmg, behind ? "back" : "chest", "knife");
  }

  private damage(by: Player, victim: Player, amount: number, zone: string, wid: KillSource) {
    if (!victim.alive || this.phase !== "playing") return;
    if (victim.protectedUntil > this.now && victim !== by) return;
    if (this.mode === "parkour") return;
    // Headshots only: guns do nothing below the neck.
    if (this.mutator === "headshots" && wid in WEAPONS && zone !== "head" && wid !== "knife" && wid !== "burnout") return;
    // One Shot: the revolver and the knife always kill.
    if (this.mode === "oneshot" && (wid === ONESHOT.weapon || wid === ONESHOT.knife)) amount = Math.max(amount, 9999);
    const environmental = !(wid in WEAPONS) || wid === "burnout";
    const dmg = amount * (environmental ? victim.mods.explosiveMult : 1);
    if (dmg <= 0) { victim.lastDamageAt = this.now; return; }
    victim.hp -= dmg;
    victim.lastDamageAt = this.now;
    const kill = victim.hp <= 0;
    // Hazard zones tick every frame; only report those hits a few times a second.
    const zoneTick = wid === "fire" || wid === "shock";
    if (!zoneTick || kill || this.tick % 15 === 0) this.events.push({ e: "hit", by: by.id, target: victim.id, zone, dmg: Math.round(dmg), kill });
    if (!kill) return;
    victim.hp = 0;
    this.dropGun(victim, victim.weapon.slot);
    victim.alive = false;
    victim.deaths++;
    victim.streak = 0;
    victim.overdriveUntil = 0;
    victim.respawnAt = this.now + (this.mode === "range" ? 1.2 : isRoundMode(this.mode) ? ELIM_OUT : PLAYER.respawnTime);
    if (this.mode === "oneshot") {
      victim.level = Math.max(0, victim.level - 1);
      if (victim.level === 0) {
        victim.respawnAt = this.now + ELIM_OUT;
        const left = [...this.players.values()].filter((p) => p.level > 0).length;
        this.events.push({ e: "msg", text: `${victim.name} is out${left > 1 ? ` · ${left} left` : ""}` });
      }
    }
    const trick = isTricking(by.move);
    this.events.push({ e: "kill", killer: by.id, victim: victim.id, weapon: wid, headshot: zone === "head", trick });
    // Bots sometimes tag a nearby wall after a kill.
    if (by.bot && by !== victim && by.alive && this.now - by.lastSprayAt > 30 && Math.random() < 0.25) {
      const eye: Vec3 = { x: by.move.pos.x, y: by.move.pos.y + eyeHeight(by.move), z: by.move.pos.z };
      for (let k = 0; k < 8; k++) {
        const dir = lookDir(by.lastInput.yaw + (k * Math.PI) / 4, -0.05);
        const hit = sprayHit(eye, dir, this.map.boxes);
        if (hit && Math.abs(hit.n.y) < 0.5) { by.lastSprayAt = this.now; this.events.push({ e: "spray", by: by.id, at: hit.at, n: hit.n, card: by.card }); break; }
      }
    }
    // Infected: any survivor death turns them.
    if (this.mode === "infected" && victim.team === 0) {
      victim.team = 1;
      this.events.push({ e: "msg", text: `${victim.name} was infected` });
      const left = [...this.players.values()].filter((p) => p.team === 0);
      if (left.length === 1) this.events.push({ e: "msg", text: `${left[0]!.name} is the last survivor!` });
    }
    if (by === victim) {
      // A Juggernaut who dies by their own hand drops it: the next kill takes it.
      if (this.isJugg(victim)) { this.jugg = null; victim.level = 0; this.events.push({ e: "msg", text: "The Juggernaut fell. Next kill takes it!" }); }
      if (this.mode === "juggernaut") return;
      if (!this.teams) by.score = Math.max(0, by.score - 1);
      if (this.mode === "ffa") by.level = by.score;
      return;
    }
    by.kills++;
    by.streak++;
    if (this.mutator === "vampire" && by.alive) by.hp = Math.max(by.hp, this.isJugg(by) ? JUGG.hp : maxHealthFor(this.hardcore));
    const streaks = this.mode !== "oneshot" && this.mode !== "juggernaut";
    if (streaks && by.streak === STREAKS.pulse.kills) this.callPulse(by);
    if (streaks && by.streak === STREAKS.sentry.kills) this.callSentry(by);
    if (streaks && by.streak === STREAKS.mortar.kills) this.callMortar(by);
    if (streaks && by.streak === STREAKS.overdrive.kills) { by.overdriveUntil = this.now + STREAKS.overdrive.seconds; this.events.push({ e: "streak", by: by.id, kind: "overdrive" }); }
    if (by.mods.resupply && streaks) {
      const s = by.weapon.slot;
      by.weapon.ammo[s] = withAttachment(weapon(by.weapon.loadout[s] ?? by.weapon.loadout[0]), by.weapon.att?.[s]).mag;
      by.lethalN = Math.max(by.lethalN, 1);
    }
    switch (this.mode) {
      case "tdm":
        this.teamScore[by.team as 0 | 1]++;
        by.score += 100;
        break;
      case "hotzone":
      case "strongholds":
        by.score += 100;
        break;
      case "relay":
        by.score += 100;
        if (this.beacons.some((b) => b.carrier === victim.id)) by.score += RELAY.carrierKillScore;
        break;
      case "harvest":
        // The kill itself scores nothing for the team: the core it drops does.
        by.score += 50;
        this.cores.push({ id: ++this.coreSeq, at: { x: victim.move.pos.x, y: victim.move.pos.y, z: victim.move.pos.z }, team: victim.team, until: this.now + 30 });
        break;
      case "ffa":
      case "range":
        by.score++;
        // The HUD reads level for solo modes.
        by.level = by.score;
        break;
      case "juggernaut":
        if (this.isJugg(by)) by.score++;
        else if (this.isJugg(victim) || !this.jugg || !this.players.has(this.jugg)) this.makeJugg(by);
        break;
      case "oneshot": {
        by.score += 100;
        // A kill earns a round: in the gun if it fits, else in reserve.
        const mag = weapon(ONESHOT.weapon).mag;
        if (by.weapon.ammo[0] < mag) by.weapon.ammo[0]++;
        else by.weapon.reserve[0]++;
        break;
      }
      case "slipstream": {
        const pts = trick ? 2 : 1;
        this.teamScore[by.team as 0 | 1] += pts;
        by.score += 100 * pts;
        break;
      }
      case "gungame":
        if (wid === "knife" && victim.level > 0) victim.level--;
        victim.score = victim.level;
        by.level++;
        by.score = by.level;
        if (by.level < GUN_GAME_LADDER.length) this.promote(by);
        break;
      case "infected":
        by.score += by.team === 1 ? 100 : 50;
        break;
      case "elimination":
      case "breach":
        by.score += 100;
        break;
      case "teamgungame":
        this.teamScore[by.team as 0 | 1]++;
        by.score += 100;
        if (wid === "knife" && this.teamScore[victim.team as 0 | 1] > 0) this.teamScore[victim.team as 0 | 1]--;
        for (const mate of this.players.values()) if (mate.team === by.team && mate.alive) this.promote(mate);
        break;
    }
  }

  // ---------------------------------------------------------------- match browser

  /** Public matches: anyone who hasn't touched the controls for IDLE_KICK seconds is sent back to the menu, making room for others. */
  private kickIdle(now: number) {
    for (const p of [...this.players.values()]) {
      if (p.bot || !p.ws) continue;
      if (now - Math.max(p.activeAt ?? 0, this.startedAt, p.joinedAt) < IDLE_KICK) continue;
      try { p.ws.close(4000, "idle"); } catch { /* already closed */ }
      this.leave(p.id);
    }
  }

  /** Listed lobby: start 30 s after a second person shows up (or sooner, when every guest is ready). The host can still start any time. */
  private stepAutoStart(now: number) {
    const humans = [...this.players.values()].filter((p) => !p.bot);
    const guests = humans.filter((p) => !this.isHost(p));
    if (guests.length && guests.every((p) => p.ready) && this.autoStartAt && this.autoStartAt - now > 5) { this.autoStartAt = now + 5; this.broadcastLobby(); }
    if (humans.length < 2) { if (this.autoStartAt) { this.autoStartAt = 0; this.broadcastLobby(); } return; }
    if (!this.autoStartAt) { this.autoStartAt = now + AUTO_START; this.broadcastLobby(); }
    else if (now >= this.autoStartAt) { this.autoStartAt = 0; this.startCountdown(); }
  }

  private directory() { return this.env.DIRECTORY?.get(this.env.DIRECTORY.idFromName("global")); }

  private report() {
    const list = [...this.players.values()];
    const host = list.filter((p) => !p.bot).sort((a, b) => a.joinedAt - b.joinedAt)[0];
    const body = { code: this.code, mode: this.mode, map: this.mapId, phase: this.phase, humans: list.filter((p) => !p.bot).length, bots: list.filter((p) => p.bot).length, host: host?.name ?? "" };
    void this.directory()?.fetch("https://directory/report", { method: "POST", body: JSON.stringify(body) }).catch(() => {});
  }

  private unlist() {
    void this.directory()?.fetch("https://directory/remove", { method: "POST", body: JSON.stringify({ code: this.code }) }).catch(() => {});
  }

  // ---------------------------------------------------------------- infected

  /** Elimination: a round ends when one side is wiped or the round clock runs out; then a short break and everyone respawns. */
  private stepElimination() {
    const now = this.now;
    if (this.phase !== "playing") return;
    const list = [...this.players.values()];
    if (this.roundBreakUntil) {
      if (now < this.roundBreakUntil) return;
      this.roundBreakUntil = 0;
      this.roundStart = now;
      this.resetWorld();
      for (const p of list) { this.equip(p); this.spawn(p); }
      this.events.push({ e: "round", start: this.roundNo() });
      return;
    }
    const alive: [number, number] = [0, 0];
    const present: [number, number] = [0, 0];
    for (const p of list) { present[p.team as 0 | 1]++; if (p.alive) alive[p.team as 0 | 1]++; }
    if (!present[0] || !present[1]) return;
    let winner: number | null = -1;
    if (this.mode === "breach") winner = this.breachWinner(alive);
    else if (!alive[0] && !alive[1]) winner = null;
    else if (!alive[0]) winner = 1;
    else if (!alive[1]) winner = 0;
    else if (now - this.roundStart >= ELIM_ROUND) {
      // Out of time: more players standing wins, then more health left.
      const hp = [0, 1].map((t) => list.filter((p) => p.alive && p.team === t).reduce((s, p) => s + p.hp, 0));
      winner = alive[0] !== alive[1] ? (alive[0] > alive[1] ? 0 : 1) : hp[0] !== hp[1] ? (hp[0]! > hp[1]! ? 0 : 1) : null;
    }
    if (winner === -1) return;
    if (winner !== null) {
      this.teamScore[winner as 0 | 1]++;
      for (const p of list) if (p.team === winner) p.score += 50;
    }
    this.events.push({ e: "round", winner });
    // A dead player waits out the break with everyone else.
    for (const p of list) if (!p.alive) p.respawnAt = now + ELIM_OUT;
    this.roundBreakUntil = now + ELIM_BREAK;
  }

  // ---------------------------------------------------------------- breach

  private sites: BreachSite[] = [];
  /** The planted charge: where, which site, who planted it, and when it blows. */
  private bomb: { x: number; y: number; z: number; site: "A" | "B"; by: string; at: number } | null = null;
  private bombDefused = false;
  private bombBlown = false;

  private roundTime() { return this.mode === "breach" ? BREACH.roundTime : ELIM_ROUND; }
  private attackTeam() { return attackersIn(this.roundsPlayed); }

  /** Who wins the Breach round right now, or -1 to play on. */
  private breachWinner(alive: [number, number]): number | null {
    const att = this.attackTeam(), def = 1 - att;
    if (this.bombBlown) return att;
    if (this.bombDefused) return def;
    if (this.bomb) return alive[def] ? -1 : att;
    if (!alive[att]) return def;
    if (!alive[def]) return att;
    if (this.now - this.roundStart >= BREACH.roundTime) return def;
    return -1;
  }

  /** Planting, defusing and the fuse. Bots hold use whenever they are in place and see no enemy. */
  private stepBreach() {
    if (this.phase !== "playing" || this.roundBreakUntil) return;
    if (!this.sites.length) this.sites = breachSites(this.map);
    const att = this.attackTeam();
    if (this.bomb && !this.bombBlown && !this.bombDefused && this.now >= this.bomb.at) {
      this.bombBlown = true;
      const by = this.players.get(this.bomb.by) ?? [...this.players.values()].find((p) => p.team === att);
      const at = { x: this.bomb.x, y: this.bomb.y + 0.5, z: this.bomb.z };
      if (by) this.explode(by, at, BREACH.blastRadius, BREACH.blastDamage, "charge");
      this.events.push({ e: "charge", kind: "blown", site: this.bomb.site, team: att });
      return;
    }
    if (this.bombBlown || this.bombDefused) return;
    for (const p of this.players.values()) {
      if (!p.alive) { p.actT = 0; continue; }
      const pos = p.move.pos;
      const site = siteAt(this.sites, pos.x, pos.z);
      const canPlant = !this.bomb && p.team === att && site !== null && pos.y < 3;
      const canDefuse = !!this.bomb && p.team !== att && Math.hypot(this.bomb.x - pos.x, this.bomb.z - pos.z) < BREACH.defuseReach && Math.abs(this.bomb.y - pos.y) < 1.5;
      // Bots go for it unless someone is close enough to punish them.
      const foe = p.bot?.targetId ? this.players.get(p.bot.targetId) : undefined;
      const wants = p.bot ? !foe || !foe.alive || Math.hypot(foe.move.pos.x - pos.x, foe.move.pos.z - pos.z) > 14 : !!p.acting;
      if (!wants || !(canPlant || canDefuse)) { p.actT = 0; continue; }
      p.actT = (p.actT ?? 0) + TICK_SECONDS;
      if (canPlant && p.actT >= BREACH.plantTime) {
        this.bomb = { x: pos.x, y: pos.y, z: pos.z, site: site!.label, by: p.id, at: this.now + BREACH.fuse };
        p.score += BREACH.plantScore;
        p.actT = 0;
        this.events.push({ e: "charge", kind: "planted", by: p.id, site: site!.label, team: att });
      } else if (canDefuse && p.actT >= BREACH.defuseTime) {
        this.bombDefused = true;
        p.score += BREACH.defuseScore;
        p.actT = 0;
        this.events.push({ e: "charge", kind: "defused", by: p.id, site: this.bomb!.site, team: 1 - att });
      }
    }
  }

  /** Bots: attackers head for their site (then guard the charge), defenders hold a site or go defuse. */
  private breachGoal(p: Player): Vec3 | null {
    if (!this.sites.length) this.sites = breachSites(this.map);
    // Precise goals (walk-grid routed) only where the bot must stand on the spot: defusing, or planting.
    const attacking = p.team === this.attackTeam();
    if (this.bomb) return { x: this.bomb.x, y: 0, z: this.bomb.z, precise: !attacking } as Vec3;
    const s = this.sites[(p.bot?.seed ?? 0) % this.sites.length]!;
    return { x: s.x, y: 0, z: s.z, precise: attacking } as Vec3;
  }

  private breachState() {
    const r = (n: number) => Math.round(n * 100) / 100;
    const act = [...this.players.values()].filter((p) => (p.actT ?? 0) > 0).map((p) => ({ id: p.id, kind: (this.bomb ? "defuse" : "plant") as "plant" | "defuse", t: r(Math.min(1, (p.actT ?? 0) / (this.bomb ? BREACH.defuseTime : BREACH.plantTime))) }));
    return {
      attack: this.attackTeam(),
      sites: this.sites,
      bomb: this.bomb && !this.bombBlown ? { x: r(this.bomb.x), y: r(this.bomb.y), z: r(this.bomb.z), site: this.bomb.site, left: r(Math.max(0, this.bomb.at - this.now)) } : undefined,
      act: act.length ? act : undefined,
    };
  }

  /** Rounds played so far plus the one in progress (draws count). */
  private roundNo() { return ++this.roundsPlayed; }

  /** Keep the head count in teamScore (survivors, infected), refill the infected if they all left, and pay survivors for staying alive. */
  private stepInfected(frozen: boolean) {
    const list = [...this.players.values()];
    let infected = list.filter((p) => p.team === 1);
    const survivors = list.filter((p) => p.team === 0);
    if (this.phase === "playing" && !infected.length && survivors.length >= 2) {
      const pick = survivors[Math.floor(Math.random() * survivors.length)]!;
      pick.team = 1;
      this.equip(pick);
      pick.lethalN = 0;
      pick.hp = Math.min(pick.hp, INFECTED_HP);
      this.events.push({ e: "msg", text: `${pick.name} is now infected` });
      infected = [pick];
    }
    this.teamScore = [list.filter((p) => p.team === 0).length, infected.length];
    if (!frozen && this.phase === "playing" && this.tick % (60 * 5) === 0) for (const p of survivors) if (p.alive && p.team === 0) p.score += 10;
  }

  // ---------------------------------------------------------------- hotzone

  private zone(): ZoneState | undefined {
    const p = this.zonePoints[this.zoneIdx % Math.max(1, this.zonePoints.length)];
    if (!p) return undefined;
    return { x: p.x, z: p.z, r: HOTZONE.radius, owner: this.zoneOwnerNow, next: Math.max(0, Math.round((this.zoneMovesAt - this.now) * 10) / 10) };
  }

  /** The point bots head for when they have nothing to shoot. */
  private cores: Array<{ id: number; at: Vec3; team: number; until: number }> = [];
  private coreSeq = 0;

  /** Pick-ups: an enemy core scores for your team, your own team's core is denied. */
  private stepCores() {
    const now = this.now;
    this.cores = this.cores.filter((c) => c.until > now);
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const i = this.cores.findIndex((c) => Math.hypot(c.at.x - p.move.pos.x, c.at.z - p.move.pos.z) < 1.4 && Math.abs(c.at.y - p.move.pos.y) < 2.2);
      if (i < 0) continue;
      const c = this.cores.splice(i, 1)[0]!;
      const scored = c.team !== p.team;
      if (scored) { this.teamScore[p.team as 0 | 1]++; p.score += 100; } else p.score += 50;
      this.events.push({ e: "core", by: p.id, scored });
    }
  }

  /** Bots in Harvest head for the nearest core they can see. */
  private nearestCore(p: Player): Vec3 | null {
    let best: Vec3 | null = null, bd = 25;
    for (const c of this.cores) {
      const d = Math.hypot(c.at.x - p.move.pos.x, c.at.z - p.move.pos.z);
      if (d < bd) { bd = d; best = { x: c.at.x, y: 0, z: c.at.z, precise: true } as Vec3; }
    }
    return best;
  }

  /** Strongholds: each point ticks on its own; held points score every second. */
  private stepFlags() {
    const list = [...this.players.values()];
    for (const f of this.flags) {
      const inside = list.filter((p) => p.alive && p.move.pos.y < STRONGHOLD.maxHeight && Math.hypot(p.move.pos.x - f.x, p.move.pos.z - f.z) < f.r);
      const change = stepFlag(f, inside.map((p) => p.team), TICK_SECONDS);
      if (!change) continue;
      const team = change === "captured" ? f.owner : inside[0]?.team ?? -1;
      for (const p of inside) p.score += change === "captured" ? STRONGHOLD.captureScore : STRONGHOLD.neutralScore;
      this.events.push({ e: "flag", label: f.label, team: change === "captured" ? team : -1 });
    }
    this.flagAcc += TICK_SECONDS;
    while (this.flagAcc >= 1) {
      this.flagAcc -= 1;
      for (const f of this.flags) if (f.owner === 0 || f.owner === 1) this.teamScore[f.owner] += STRONGHOLD.pointsPerSecond;
    }
  }

  /** Relay: move the beacons, score captures, call out every change. */
  private stepRelay() {
    const list = [...this.players.values()].map((p) => ({ id: p.id, team: p.team, alive: p.alive, x: p.move.pos.x, y: p.move.pos.y, z: p.move.pos.z }));
    for (const ev of stepBeacons(this.beacons, list, TICK_SECONDS)) {
      const by = ev.by ? this.players.get(ev.by) : undefined;
      if (by && ev.kind === "grab") by.score += RELAY.grabScore;
      if (by && ev.kind === "return") by.score += RELAY.returnScore;
      if (ev.kind === "capture") {
        const t = 1 - ev.team;
        if (t === 0 || t === 1) this.teamScore[t]++;
        if (by) by.score += RELAY.captureScore;
      }
      this.events.push({ e: "beacon", kind: ev.kind, team: ev.team, by: ev.by });
    }
  }

  /**
   * Relay bots: a carrier runs home; otherwise bots split by id between chasing
   * their own stolen or dropped beacon and going for the enemy's.
   */
  private relayGoal(p: Player): Vec3 | null {
    const own = this.beacons.find((b) => b.team === p.team), enemy = this.beacons.find((b) => b.team !== p.team);
    if (!own || !enemy) return null;
    if (enemy.carrier === p.id) return { x: own.home.x, y: 0, z: own.home.z, precise: true } as Vec3;
    const defender = [...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 2 === 0;
    const ownAway = !beaconHome(own);
    if (ownAway && (defender || own.carrier === null)) return { x: own.p[0], y: 0, z: own.p[2], precise: true } as Vec3;
    // Escort a teammate carrying the enemy beacon, or go take it.
    return { x: enemy.p[0], y: 0, z: enemy.p[2], precise: enemy.carrier === null } as Vec3;
  }

  /** Bots in Strongholds go for the nearest point their team does not hold. */
  private flagGoal(p: Player): Vec3 | null {
    const pos = p.move.pos;
    const want = this.flags.filter((f) => f.owner !== p.team || f.contested || Math.abs(f.prog) < 1);
    const pool = want.length ? want : this.flags;
    const f = [...pool].sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z))[0];
    return f ? { x: f.x, y: 0, z: f.z } : null;
  }

  private objective(): Vec3 | null {
    const p = this.zonePoints[this.zoneIdx % Math.max(1, this.zonePoints.length)];
    return p ? { x: p.x, y: 0, z: p.z } : null;
  }

  private stepZone() {
    if (this.zoneMovesAt === 0) this.zoneMovesAt = this.now + HOTZONE.moveEvery;
    if (this.now >= this.zoneMovesAt) {
      this.zoneIdx = (this.zoneIdx + 1) % this.zonePoints.length;
      this.zoneMovesAt = this.now + HOTZONE.moveEvery;
      this.events.push({ e: "zone", moved: true });
    }
    const z = this.zonePoints[this.zoneIdx]!;
    const inside = [...this.players.values()].filter((p) => p.alive && p.move.pos.y < HOTZONE.maxHeight && Math.hypot(p.move.pos.x - z.x, p.move.pos.z - z.z) < HOTZONE.radius);
    const owner = zoneOwner(inside.map((p) => p.team));
    if (owner !== this.zoneOwnerNow && (owner === 0 || owner === 1)) this.events.push({ e: "zone", moved: false, team: owner });
    this.zoneOwnerNow = owner;
    this.zoneAcc += TICK_SECONDS;
    while (this.zoneAcc >= 1) {
      this.zoneAcc -= 1;
      if (owner === 0 || owner === 1) {
        this.teamScore[owner] += HOTZONE.pointsPerSecond;
        for (const p of inside) p.score += HOTZONE.playerScore;
      }
    }
  }

  // ---------------------------------------------------------------- scorestreaks

  /** Perks plus Overdrive while it runs. */
  private modsOf(p: Player) { return (p.overdriveUntil ?? 0) > this.now && p.alive ? overdriveMods(p.mods) : p.mods; }

  private callPulse(by: Player) {
    this.pulses.push({ team: by.team, owner: by.id, until: this.now + STREAKS.pulse.seconds });
    this.events.push({ e: "streak", by: by.id, kind: "pulse" });
  }

  /** Drop a turret just in front of the caller, or at their feet if that spot is blocked. */
  private callSentry(by: Player) {
    this.events.push({ e: "streak", by: by.id, kind: "sentry" });
    const f = lookDir(by.lastInput.yaw, 0);
    const base = { x: by.move.pos.x, y: by.move.pos.y, z: by.move.pos.z };
    const ahead = { x: base.x + f.x * 1.2, y: base.y, z: base.z + f.z * 1.2 };
    // Called mid-air: drop it onto whatever is below.
    if (!by.move.grounded) base.y = this.floorBelow(base);
    ahead.y = base.y;
    const clear = !collidesAny(playerAabb({ ...ahead, y: ahead.y + 0.05 }, 0.35, 1.2), this.map.boxes) && onGround(ahead, 0.35, this.map.boxes);
    this.sentries.push({ id: ++this.sentrySeq, pos: clear ? ahead : base, yaw: by.lastInput.yaw, team: by.team, ownerId: by.id, until: this.now + STREAKS.sentry.seconds, nextShot: 0 });
  }

  /** Height of the highest surface under a point (the ground is 0). */
  private floorBelow(p: Vec3): number {
    let y = 0;
    for (const b of this.map.boxes) {
      if (p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z && b.max.y <= p.y + 0.1 && b.max.y > y) y = b.max.y;
    }
    return y;
  }

  /** Turrets turn toward the nearest enemy they can see and fire in short, slightly inaccurate bursts. */
  private stepSentries() {
    const def = STREAKS.sentry;
    this.sentries = this.sentries.filter((s) => s.until > this.now && this.players.has(s.ownerId));
    const targets = [...this.players.values()].map((p) => ({ id: p.id, team: p.team, pos: p.move.pos, alive: p.alive, p }));
    for (const s of this.sentries) {
      const owner = this.players.get(s.ownerId)!;
      const head = { x: s.pos.x, y: s.pos.y + def.height, z: s.pos.z };
      const aim = aimSentry(s, targets, this.teams, this.map.boxes, this.smokes);
      if (!aim || !aim.fire || this.now < s.nextShot || aim.target.p.protectedUntil > this.now) continue;
      const target = aim.target.p, best = aim.d, tp = target.move.pos;
      s.nextShot = this.now + 60 / def.rpm;
      const hit = Math.random() < Math.max(0.3, 0.95 - best / def.range * 0.6);
      const to = { x: tp.x + (hit ? 0 : (Math.random() - 0.5) * 1.6), y: tp.y + 1.1 + (hit ? 0 : (Math.random() - 0.3) * 1.2), z: tp.z + (hit ? 0 : (Math.random() - 0.5) * 1.6) };
      this.events.push({ e: "shot", by: s.ownerId, from: head, to, weapon: "spur", src: "sentry" });
      if (hit) this.damage(owner, target, def.damage, "chest", "sentry");
    }
  }

  private callMortar(by: Player) {
    this.events.push({ e: "streak", by: by.id, kind: "mortar" });
    const m = STREAKS.mortar;
    const enemies = [...this.players.values()].filter((v) => v.alive && v !== by && (!this.teams || v.team !== by.team));
    for (let i = 0; i < m.shells; i++) {
      const t = enemies[i % Math.max(1, enemies.length)];
      const base = t ? t.move.pos : { x: (Math.random() * 2 - 1) * this.map.half * 0.6, y: 0, z: (Math.random() * 2 - 1) * this.map.half * 0.6 };
      const a = Math.random() * Math.PI * 2, r = Math.random() * m.spread;
      const at = { x: base.x + Math.cos(a) * r, y: 0.1, z: base.z + Math.sin(a) * r };
      const time = this.now + m.warn + i * m.gap;
      this.mortars.push({ at, time, owner: by });
      this.events.push({ e: "mortar", at, in: +(time - this.now).toFixed(2) });
    }
  }

  // ---------------------------------------------------------------- gear and hazards

  private throwGear(p: Player, input: PlayerInput, gear: GearId) {
    const eye: Vec3 = { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move), z: p.move.pos.z };
    const dir = lookDir(input.yaw, Math.min(1.2, input.pitch + 0.08));
    this.projectiles.push(throwFrom(this.nextProjectile++, gear, p.id, p.team, eye, dir, p.move.vel));
    this.events.push({ e: "throw", by: p.id, gear });
    p.protectedUntil = 0;
  }

  /** Bottomless gear: top lethals and tacticals back up on a timer. */
  private gearRefillAt = 0;
  private refillGear() {
    if (this.now < this.gearRefillAt) return;
    this.gearRefillAt = this.now + GEAR_REFILL;
    if (this.mode === "oneshot" || this.mode === "parkour") return;
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (!(this.mode === "infected" && p.team === 1)) p.lethalN = Math.max(p.lethalN, 1 + p.mods.extraGear);
      p.tacticalN = Math.max(p.tacticalN, 2 + p.mods.extraGear);
    }
  }

  private stepWorld(frozen: boolean) {
    const now = this.now;
    this.smokes = this.smokes.filter((c) => c.until > now);
    this.pulses = this.pulses.filter((p) => p.until > now);
    if (this.zonePoints.length && !frozen) this.stepZone();
    if (this.flags.length && !frozen) this.stepFlags();
    if (this.beacons.length && !frozen) this.stepRelay();
    if (this.drops.length) this.drops = this.drops.filter((d) => d.until > now);
    if (this.mutator === "bottomless" && !frozen && this.phase === "playing") this.refillGear();
    if (this.mode === "harvest" && !frozen) this.stepCores();
    if (this.mode === "infected") this.stepInfected(frozen);
    if (this.sentries.length && !frozen) this.stepSentries();
    if (this.mode === "breach" && !frozen) this.stepBreach();
    if (isRoundMode(this.mode) && !frozen) this.stepElimination();
    if (this.mortars.length) {
      const due = this.mortars.filter((m) => m.time <= now);
      this.mortars = this.mortars.filter((m) => m.time > now);
      for (const m of due) if (this.players.has(m.owner.id)) this.explode(m.owner, m.at, STREAKS.mortar.radius, STREAKS.mortar.damage, "mortar");
    }
    for (let i = 0; i < this.barrels.length; i++) {
      if (this.barrelDownUntil[i]! > 0 && now >= this.barrelDownUntil[i]!) { this.barrelDownUntil[i] = 0; this.barrelHp[i] = BARREL.hp; }
    }
    if (frozen) return;
    const keep: Projectile[] = [];
    for (const pr of this.projectiles) {
      const g = GEAR[pr.gear];
      const owner = this.players.get(pr.owner);
      if (!owner) continue;
      const before = { ...pr.pos };
      const landed = stepProjectile(pr, TICK_SECONDS, this.map.boxes);
      if (g.impact && this.knifeStep(owner, pr, before)) continue;
      if (landed && !g.fuseOnThrow && !g.trap) pr.fuse = g.fuse;
      if (g.trap && pr.landed) {
        if (pr.arm > 0) pr.arm -= TICK_SECONDS;
        else if (!pr.triggered) {
          for (const v of this.players.values()) {
            if (!v.alive || v === owner || v.mods.ghost || (this.teams && v.team === pr.team)) continue;
            if (dist(v.move.pos, pr.pos) < g.trap.triggerRadius) { pr.triggered = true; pr.fuse = g.fuse; break; }
          }
        }
      }
      pr.fuse -= TICK_SECONDS;
      if (pr.fuse > 0) { keep.push(pr); continue; }
      this.detonate(owner, pr);
    }
    this.projectiles = keep;
    if (this.phase !== "playing") return;
    for (const zone of this.map.zones ?? []) {
      for (const v of this.players.values()) {
        if (v.alive && inZone(v.move.pos, zone)) {
          v.stunUntil = zone.kind === "shock" ? Math.max(v.stunUntil, now + 0.4) : v.stunUntil;
          this.damage(v, v, zone.dps * TICK_SECONDS, "chest", zone.kind);
        }
      }
    }
  }

  /**
   * Talon Knife: in flight it kills the first enemy it passes through; stuck in the world it
   * waits for its owner to walk over it. Returns true when the knife is gone.
   */
  private knifeStep(owner: Player, pr: Projectile, from: Vec3): boolean {
    if (!pr.landed || pr.vel.x || pr.vel.y || pr.vel.z) {
      let best: Player | null = null, bt = Infinity;
      for (const v of this.players.values()) {
        if (!v.alive || v === owner || (this.teams && v.team === owner.team)) continue;
        const box = playerAabb(v.move.pos, PLAYER.radius, playerHeight(v.move));
        const t = segmentHitsBox(from, pr.pos, box.min, box.max, 0.12);
        if (t !== null && t < bt) { bt = t; best = v; }
      }
      if (best) {
        const hy = from.y + (pr.pos.y - from.y) * bt - best.move.pos.y;
        this.damage(owner, best, GEAR[pr.gear].impact!.damage, hy > playerHeight(best.move) - 0.35 ? "head" : "chest", pr.gear);
        return true;
      }
    }
    if (pr.landed && owner.alive && dist(owner.move.pos, pr.pos) < 1.5 && Math.abs(owner.move.pos.y - pr.pos.y) < 2) {
      owner.lethalN++;
      return true;
    }
    return false;
  }

  private detonate(owner: Player, pr: Projectile) {
    const g = GEAR[pr.gear];
    const at = { ...pr.pos, y: pr.pos.y + 0.1 };
    if (g.blast) this.explode(owner, at, g.blast.radius, g.blast.damage, pr.gear);
    if (g.smoke) this.smokes.push({ at: { ...at, y: at.y + 1.2 }, radius: g.smoke.radius, until: this.now + g.smoke.duration });
    if (g.stun) {
      this.events.push({ e: "stun", at });
      for (const v of this.players.values()) {
        if (!v.alive || (v !== owner && this.teams && v.team === owner.team)) continue;
        const c = { x: v.move.pos.x, y: v.move.pos.y + 1, z: v.move.pos.z };
        const d = dist(c, at);
        if (d > g.stun.radius || !lineOfSight(at, c, this.map.boxes)) continue;
        const k = v === owner ? 0.4 : 1 - (d / g.stun.radius) * 0.5;
        v.stunUntil = Math.max(v.stunUntil, this.now + g.stun.seconds * k * v.mods.stunMult);
        if (g.stun.damage > 0 && v !== owner) this.damage(owner, v, g.stun.damage, "chest", pr.gear);
      }
    }
  }

  private shootBarrel(by: Player, point: Vec3, dmg: number) {
    this.barrels.forEach((b, i) => {
      if (this.barrelDownUntil[i]! > 0 || !pointOnBarrel(point, b)) return;
      this.barrelHp[i]! -= dmg;
      if (this.barrelHp[i]! > 0) return;
      this.barrelDownUntil[i] = this.now + BARREL.respawn;
      this.explode(by, b.center, BARREL.radius, BARREL.damage, "barrel");
    });
  }

  private worldState(): WorldState {
    const r = (v: number) => Math.round(v * 100) / 100;
    return {
      gear: this.projectiles.map((pr) => ({
        id: pr.id, g: pr.gear, p: [r(pr.pos.x), r(pr.pos.y), r(pr.pos.z)] as [number, number, number],
        armed: pr.landed && pr.arm <= 0, team: pr.team, owner: pr.owner,
      })),
      smoke: this.smokes.map((c) => ({ p: [r(c.at.x), r(c.at.y), r(c.at.z)] as [number, number, number], r: c.radius, left: r(c.until - this.now) })),
      down: this.barrels.flatMap((b, i) => (this.barrelDownUntil[i]! > 0 ? [b.prop] : [])),
      zone: this.zonePoints.length ? this.zone() : undefined,
      breach: this.mode === "breach" && this.sites.length ? this.breachState() : undefined,
      drops: this.drops.length ? this.drops.map((d) => ({ id: d.id, w: d.w, p: d.p })) : undefined,
      flags: this.flags.length ? this.flags.map((f) => ({ ...f, prog: r(f.prog) })) : undefined,
      beacons: this.beacons.length ? this.beacons.map((b) => ({ ...b, p: [r(b.p[0]), r(b.p[1]), r(b.p[2])] as [number, number, number], dropped: r(b.dropped) })) : undefined,
      cores: this.mode === "harvest" ? this.cores.map((c) => ({ id: c.id, p: [r(c.at.x), r(c.at.y), r(c.at.z)] as [number, number, number], team: c.team })) : undefined,
      pulses: this.pulses.map((p) => ({ team: p.team, owner: p.owner, left: r(p.until - this.now) })),
      sentries: this.sentries.length ? this.sentries.map((s) => ({ id: s.id, p: [r(s.pos.x), r(s.pos.y), r(s.pos.z)] as [number, number, number], yaw: r(s.yaw), team: s.team, owner: s.ownerId, left: r(s.until - this.now) })) : undefined,
    };
  }

  private promote(p: Player) {
    const w = this.ladderWeapon(p);
    if (p.weapon.loadout[0] === w) return;
    p.weapon = newWeaponState([w, "knife"]);
    this.events.push({ e: "msg", text: `${p.name} is on ${weapon(w).name}` });
  }

  private snapshot() {
    const players: NetPlayer[] = [...this.players.values()].map((p) => ({
      id: p.id,
      pos: round3(p.move.pos),
      yaw: +p.lastInput.yaw.toFixed(3),
      pitch: +p.lastInput.pitch.toFixed(3),
      hp: Math.ceil(p.hp),
      alive: p.alive,
      team: p.team,
      weapon: activeWeapon(p.weapon).id,
      crouch: p.move.crouched,
      slide: p.move.slide > 0,
      ads: p.weapon.ads > 0.5,
      kills: p.kills,
      deaths: p.deaths,
      score: p.score,
      level: this.mode === "teamgungame" ? this.teamScore[p.team as 0 | 1] : p.level,
      ping: p.bot ? 0 : p.ping,
      // The Juggernaut is always on everyone's radar.
      loud: (this.now - p.lastShotAt < 1.6 && !p.mods.ghost) || this.isJugg(p),
      zip: p.move.zip >= 0,
      quiet: p.mods.ghost,
    }));
    const events = this.events;
    this.events = [];
    let timeLeft = this.phase === "playing" ? Math.max(0, this.limits().timeLimit - (this.now - this.startedAt)) : this.limits().timeLimit;
    // Elimination shows the round clock (frozen during the break), never past the match clock.
    if (isRoundMode(this.mode)) timeLeft = Math.min(timeLeft, this.roundBreakUntil ? 0 : Math.max(0, this.roundTime() - Math.max(0, this.now - this.roundStart)));
    // Breach: once the charge is down, the clock is its fuse.
    if (this.bomb && !this.roundBreakUntil) timeLeft = Math.max(0, this.bomb.at - this.now);
    const world = this.worldState();
    const slots = new Map([...this.players.values()].map((p) => [p.id, p.slot]));
    const packed = encodePlayers(players, (id) => slots.get(id) ?? 255);
    for (const p of this.players.values()) {
      if (!p.ws) continue;
      this.sendSnap(p, packed, {
        t: "snap",
        tick: this.tick,
        ack: p.ack,
        self: this.phase === "playing" || this.phase === "countdown"
          ? {
            move: p.move, weapon: p.weapon, respawnIn: p.alive ? 0 : Math.max(0, p.respawnAt - this.now), protectedFor: Math.max(0, p.protectedUntil - this.now),
            stun: Math.max(0, p.stunUntil - this.now), overdrive: Math.max(0, (p.overdriveUntil ?? 0) - this.now), lethal: { id: p.lethal, n: p.lethalN }, tactical: { id: p.tactical, n: p.tacticalN },
          }
          : null,
        events: events.some((e) => e.e === "mark" || e.e === "say") ? events.filter((e) => (e.e !== "mark" && e.e !== "say") || !this.teams || e.team === p.team) : events,
        teamScore: [...this.teamScore],
        timeLeft,
        world,
      });
    }
    void this.lastResult;
  }

  /** Snapshot as one binary frame: JSON for the rest, packed player records. */
  private sendSnap(p: Player, packed: Uint8Array, rest: Omit<Extract<ServerMessage, { t: "snap" }>, "players">) {
    if (!p.ws) return;
    try { p.ws.send(encodeFrame(rest, packed)); } catch { this.leave(p.id); }
  }

  private freeSlot(): number {
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let s = 0;
    while (used.has(s)) s++;
    return s;
  }

  private send(p: Player, m: ServerMessage) {
    if (!p.ws) return;
    try { p.ws.send(JSON.stringify(m)); } catch { this.leave(p.id); }
  }
}

const round3 = (v: Vec3): Vec3 => ({ x: +v.x.toFixed(3), y: +v.y.toFixed(3), z: +v.z.toFixed(3) });
const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

function sanitize(i: PlayerInput): PlayerInput {
  return {
    seq: Math.floor(num(i.seq, 0, 1e12)),
    forward: num(i.forward, -1, 1),
    right: num(i.right, -1, 1),
    yaw: num(i.yaw, -1e6, 1e6),
    pitch: num(i.pitch, -1.55, 1.55),
    jump: !!i.jump, sprint: !!i.sprint, crouch: !!i.crouch, fire: !!i.fire, ads: !!i.ads,
    reload: !!i.reload, melee: !!i.melee, lethal: !!i.lethal, tactical: !!i.tactical, slot: i.slot === 1 ? 1 : 0,
    viewTick: num(i.viewTick, 0, 1e12),
  };
}
