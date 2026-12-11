import { DurableObject } from "cloudflare:workers";
import {
  GUN_GAME_LADDER, MAPS, MAP_IDS, MAX_PLAYERS, MAX_REWIND, MELEE, MODES, MODE_IDS, PLAYER, PRIMARY_IDS,
  SECONDARY_IDS, SNAPSHOT_EVERY, TICK_RATE, TICK_SECONDS,
  activeWeapon, damageAt, dist, eyeHeight, isTricking, lineOfSight, lookDir, newMoveState, newWeaponState,
  playerHeight, spreadOffset, stepMovement, stepWeapon, traceShot, weapon,
  type ClientMessage, type GameEvent, type GameMap, type LobbyState, type MapId, type MatchResult, type ModeId,
  type NetPlayer, type Phase, type PlayerInput, type ServerMessage, type Target, type Vec3, type WeaponId,
} from "@sps/shared";
import { botName, botThink, newBrain } from "./bots.ts";
import { newPlayer, type Player } from "./player.ts";
import { saveMatch, verifyUser, type SupabaseEnv } from "./supabase.ts";

export interface Env extends SupabaseEnv {
  MATCH: DurableObjectNamespace;
  ASSETS: Fetcher;
}

interface HistoryFrame {
  tick: number;
  targets: Map<string, Target>;
}

const COUNTDOWN = 3;
const END_SCREEN = 10;
const HISTORY = Math.ceil(MAX_REWIND * TICK_RATE) + 4;

/** Authoritative match room. One instance per room code. */
export class Match extends DurableObject<Env> {
  private players = new Map<string, Player>();
  private code = "";
  private phase: Phase = "lobby";
  private mode: ModeId = "tdm";
  private mapId: MapId = "yard";
  private tick = 0;
  private phaseEndsAt = 0;
  private startedAt = 0;
  private startedWall = 0;
  private teamScore: [number, number] = [0, 0];
  private events: GameEvent[] = [];
  private history: HistoryFrame[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private botCount = 0;
  private lastResult: MatchResult | null = null;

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
    this.players.set(id, p);
    this.send(p, { t: "welcome", id, tick: this.tick, lobby: this.lobbyState() });
    if (this.phase === "playing" || this.phase === "countdown") {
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
    if (this.phase === "playing") this.events.push({ e: "msg", text: `${p.name} left` });
    const humans = [...this.players.values()].filter((x) => !x.bot);
    if (humans.length === 0) {
      this.players.clear();
      this.phase = "lobby";
      this.botCount = 0;
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      return;
    }
    this.broadcastLobby();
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

  private lobbyState(): LobbyState {
    const players = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, team: p.team, ready: p.ready, bot: !!p.bot, host: this.isHost(p),
    }));
    const timer = this.phase === "countdown" || this.phase === "ended" ? Math.max(0, this.phaseEndsAt - this.now) : 0;
    return { code: this.code, phase: this.phase, mode: this.mode, map: this.mapId, players, timer };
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
        this.broadcastLobby();
        break;
      case "start":
        if (this.isHost(p) && this.phase === "lobby") this.startCountdown();
        break;
      case "addBot":
        if (this.isHost(p) && this.players.size < MAX_PLAYERS) {
          const id = `bot${++this.botCount}`;
          const bot = newPlayer(id, botName(this.botCount - 1), this.smallerTeam(), null, newBrain(this.botCount * 31), this.now);
          const prim = PRIMARY_IDS[(this.botCount * 5) % PRIMARY_IDS.length] ?? "vanta";
          bot.loadout = [prim === "longbow" || prim === "quill" ? "vanta" : prim, "hammer"];
          this.players.set(id, bot);
          if (this.phase === "playing") { this.equip(bot); this.spawn(bot); }
          this.broadcastLobby();
        }
        break;
      case "removeBot": {
        if (!this.isHost(p)) return;
        const bot = [...this.players.values()].reverse().find((x) => x.bot);
        if (bot) { this.players.delete(bot.id); this.broadcastLobby(); }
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
    this.events = [];
    this.history = [];
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.score = 0; p.level = 0; p.inputs = [];
      this.equip(p);
      this.spawn(p);
    }
    for (const p of this.players.values()) this.send(p, { t: "start", tick: this.tick, mode: this.mode, map: this.mapId });
    this.broadcastLobby();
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
    } else {
      p.weapon = newWeaponState(p.loadout);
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
      const score = minD - (occupied ? 100 : 0) + Math.random() * 4;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    p.move = newMoveState(best);
    // Face the middle of the map.
    const yaw = Math.atan2(best.x, best.z);
    p.lastInput = { ...p.lastInput, yaw, pitch: 0 };
    p.move.pos.y += 0.01;
    p.hp = PLAYER.maxHealth;
    p.alive = true;
    p.protectedUntil = this.now + PLAYER.spawnProtection;
    const keepLevel = p.weapon;
    if (this.mode === "gungame" || this.mode === "teamgungame") this.equip(p);
    else p.weapon = newWeaponState(p.loadout);
    void keepLevel;
  }

  private endMatch() {
    this.phase = "ended";
    this.phaseEndsAt = this.now + END_SCREEN;
    const list = [...this.players.values()];
    let winnerTeam: number | null = null;
    let winnerId: string | null = null;
    if (this.teams) winnerTeam = this.teamScore[0] === this.teamScore[1] ? null : this.teamScore[0] > this.teamScore[1] ? 0 : 1;
    else winnerId = [...list].sort((a, b) => b.score - a.score || b.kills - a.kills)[0]?.id ?? null;
    const result: MatchResult = {
      winnerTeam, winnerId,
      players: list.map((p) => ({ id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, score: p.score })),
    };
    this.lastResult = result;
    for (const p of list) this.send(p, { t: "end", result });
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

    if (this.phase === "countdown" && now >= this.phaseEndsAt) {
      this.phase = "playing";
      this.startedAt = now;
      this.startedWall = Date.now();
      this.broadcastLobby();
    }
    if (this.phase === "ended" && now >= this.phaseEndsAt) {
      this.phase = "lobby";
      for (const p of this.players.values()) { p.alive = false; p.ready = !!p.bot; }
      this.broadcastLobby();
    }

    const active = this.phase === "playing" || this.phase === "countdown";
    const frozen = this.phase === "countdown";
    const list = [...this.players.values()];

    for (const p of list) {
      if (!active) { p.inputs = []; continue; }
      if (!p.alive && now >= p.respawnAt && this.phase === "playing") this.spawn(p);

      let batch: PlayerInput[];
      if (p.bot) batch = [botThink(p, p.bot, list, this.map, this.tick, this.teams)];
      else {
        // Process queued inputs; catch up a little if the queue is long.
        const n = p.inputs.length > 6 ? 3 : 1;
        batch = p.inputs.splice(0, n);
      }
      for (const input of batch) this.simulate(p, input, frozen);

      if (p.alive && now - p.lastDamageAt > PLAYER.regenDelay && p.hp < PLAYER.maxHealth) {
        p.hp = Math.min(PLAYER.maxHealth, p.hp + PLAYER.regenPerSecond * TICK_SECONDS);
      }
    }

    // History for lag compensation.
    const targets = new Map<string, Target>();
    for (const p of list) if (p.alive) targets.set(p.id, { id: p.id, pos: { ...p.move.pos }, height: playerHeight(p.move) });
    this.history.push({ tick: this.tick, targets });
    if (this.history.length > HISTORY) this.history.shift();

    if (this.phase === "playing") {
      const info = MODES[this.mode];
      const elapsed = now - this.startedAt;
      const top = this.teams ? Math.max(...this.teamScore) : Math.max(0, ...list.map((p) => p.score));
      if (top >= info.scoreLimit || elapsed >= info.timeLimit) this.endMatch();
    }

    if (this.tick % SNAPSHOT_EVERY === 0) this.snapshot();
  }

  private simulate(p: Player, input: PlayerInput, frozen: boolean) {
    p.lastInput = input;
    p.ack = input.seq;
    const w = activeWeapon(p.weapon);
    const canMove = p.alive && !frozen;
    p.move = stepMovement(p.move, input, TICK_SECONDS, {
      boxes: this.map.boxes, speedMult: w.moveMult, ads: p.weapon.ads > 0.5, canMove,
    });
    const res = stepWeapon(p.weapon, input, TICK_SECONDS, p.move.sprinting, canMove && p.move.mantle < 0);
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
    const eye: Vec3 = { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move), z: p.move.pos.z };
    const moving = Math.hypot(p.move.vel.x, p.move.vel.z) > 1;
    const targets = this.rewound(input.viewTick, p);
    const pellets = w.pellets ?? 1;
    const seed = input.seq * 16 + shotIndex;
    const damage = new Map<string, { dmg: number; head: boolean; zone: string }>();
    let tracerTo: Vec3 | null = null;
    for (let i = 0; i < pellets; i++) {
      const [dy, dp] = spreadOffset(w, p.weapon.ads, seed, i, moving);
      const dir = lookDir(input.yaw + dy, input.pitch + dp);
      const hit = traceShot(eye, dir, targets, this.map.boxes, 250);
      tracerTo ??= hit.point;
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

  private explode(p: Player, at: Vec3, radius: number, maxDmg: number, wid: WeaponId) {
    this.events.push({ e: "boom", at });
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
    const eye: Vec3 = { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move), z: p.move.pos.z };
    const f = lookDir(input.yaw, 0);
    let best: Player | null = null;
    let bestD = MELEE.range + PLAYER.radius;
    for (const t of this.rewound(input.viewTick, p)) {
      const dx = t.pos.x - eye.x, dz = t.pos.z - eye.z;
      const d = Math.hypot(dx, dz);
      const dy = t.pos.y - p.move.pos.y;
      if (d > bestD || Math.abs(dy) > 1.5) continue;
      if (d > 0.3 && (dx * f.x + dz * f.z) / d < 0.5) continue;
      const v = this.players.get(t.id);
      if (v) { best = v; bestD = d; }
    }
    if (best) this.damage(p, best, MELEE.damage, "chest", "knife");
  }

  private damage(by: Player, victim: Player, amount: number, zone: string, wid: WeaponId) {
    if (!victim.alive || this.phase !== "playing") return;
    if (victim.protectedUntil > this.now && victim !== by) return;
    const dmg = Math.round(amount);
    victim.hp -= dmg;
    victim.lastDamageAt = this.now;
    const kill = victim.hp <= 0;
    this.events.push({ e: "hit", by: by.id, target: victim.id, zone, dmg, kill });
    if (!kill) return;
    victim.hp = 0;
    victim.alive = false;
    victim.deaths++;
    victim.respawnAt = this.now + PLAYER.respawnTime;
    const trick = isTricking(by.move);
    this.events.push({ e: "kill", killer: by.id, victim: victim.id, weapon: wid, headshot: zone === "head", trick });
    if (by === victim) {
      if (!this.teams) by.score = Math.max(0, by.score - 1);
      return;
    }
    by.kills++;
    switch (this.mode) {
      case "tdm":
        this.teamScore[by.team as 0 | 1]++;
        by.score += 100;
        break;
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
      case "teamgungame":
        this.teamScore[by.team as 0 | 1]++;
        by.score += 100;
        if (wid === "knife" && this.teamScore[victim.team as 0 | 1] > 0) this.teamScore[victim.team as 0 | 1]--;
        for (const mate of this.players.values()) if (mate.team === by.team && mate.alive) this.promote(mate);
        break;
    }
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
    }));
    const events = this.events;
    this.events = [];
    const timeLeft = this.phase === "playing" ? Math.max(0, MODES[this.mode].timeLimit - (this.now - this.startedAt)) : MODES[this.mode].timeLimit;
    for (const p of this.players.values()) {
      if (!p.ws) continue;
      this.send(p, {
        t: "snap",
        tick: this.tick,
        ack: p.ack,
        self: this.phase === "playing" || this.phase === "countdown"
          ? { move: p.move, weapon: p.weapon, respawnIn: p.alive ? 0 : Math.max(0, p.respawnAt - this.now), protectedFor: Math.max(0, p.protectedUntil - this.now) }
          : null,
        players,
        events,
        teamScore: [...this.teamScore],
        timeLeft,
      });
    }
    void this.lastResult;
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
    reload: !!i.reload, melee: !!i.melee, slot: i.slot === 1 ? 1 : 0,
    viewTick: num(i.viewTick, 0, 1e12),
  };
}
