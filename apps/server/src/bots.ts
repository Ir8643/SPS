import {
  grappleTarget,
  MAPS, PLAYER, TICK_SECONDS, ZIP, jumpVelocity, emptyInput, eyeHeight, forwardXZ, hash01, lineOfSight, smokeBlocks, type SmokeCloud,
  type BotSkill, type GameMap, type PlayerInput, type Vec3,
  navPath,
} from "@sps/shared";
import type { Player } from "./player.ts";

const BOT_NAMES = ["Rook", "Vesper", "Quarry", "Halcyon", "Brisk", "Tamsin", "Nyx", "Corvid", "Ember", "Juno"];
export const botName = (i: number) => `${BOT_NAMES[i % BOT_NAMES.length]} (bot)`;

export interface BotBrain {
  goal: Vec3 | null;
  stuckTicks: number;
  /** While tick is below this, a precise objective lets the bot walk around whatever blocked it. */
  detour?: number;
  /** Waypoints toward a precise objective, recomputed when it moves or every couple of seconds. */
  path?: Array<{ x: number; z: number }>;
  pathTo?: { x: number; z: number };
  pathAt?: number;
  lastPos: Vec3;
  targetId: string | null;
  seenFor: number;
  aimErrYaw: number;
  aimErrPitch: number;
  strafe: number;
  strafeTicks: number;
  fireHeld: boolean;
  seed: number;
  /** Walking to a launch pad (goal is the pad itself). */
  padGoal?: boolean;
  /** Just landed from a pad: look for a zipline on this roof. */
  wantZip?: boolean;
  /** Walking to a zipline end; ride toward `zipTo`. */
  zipTo?: Vec3 | null;
}

export function newBrain(seed: number): BotBrain {
  return { goal: null, stuckTicks: 0, lastPos: { x: 0, y: 0, z: 0 }, targetId: null, seenFor: 0, aimErrYaw: 0, aimErrPitch: 0, strafe: 0, strafeTicks: 0, fireHeld: false, seed };
}

/** Per-difficulty tuning. Normal is the original bot. */
export const SKILL: Record<BotSkill, { react: number; err: number; settle: number; turn: number; sight: number; range: number; tol: number }> = {
  easy: { react: 1.0, err: 1.6, settle: 0.985, turn: 2.4, sight: 42, range: 32, tol: 0.06 },
  normal: { react: 0.6, err: 1, settle: 0.975, turn: 3.5, sight: 60, range: 45, tol: 0.08 },
  hard: { react: 0.32, err: 0.6, settle: 0.962, turn: 5.2, sight: 75, range: 60, tol: 0.1 },
};

const angleDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Simple bot: roam toward enemies, aim with human-ish error, shoot when on target. */
/** Next spot on the walk-grid route to a precise objective. */
function waypoint(bot: Player, brain: BotBrain, map: GameMap, to: Vec3, tick: number): Vec3 {
  const pos = bot.move.pos;
  const moved = !brain.pathTo || Math.hypot(brain.pathTo.x - to.x, brain.pathTo.z - to.z) > 2.5;
  if (!brain.path || moved || tick - (brain.pathAt ?? 0) > 120) {
    brain.path = navPath(map, pos, to);
    brain.pathTo = { x: to.x, z: to.z };
    brain.pathAt = tick;
  }
  while (brain.path.length > 1 && Math.hypot(brain.path[0]!.x - pos.x, brain.path[0]!.z - pos.z) < 1.2) brain.path.shift();
  const w = brain.path[0] ?? to;
  return { x: w.x, y: 0, z: w.z };
}

/** An objective the bot must walk onto exactly. */
export type PreciseGoal = Vec3 & { precise?: boolean };

export function botThink(bot: Player, brain: BotBrain, all: Player[], map: GameMap, tick: number, teams: boolean, smokes: readonly SmokeCloud[] = [], objective: Vec3 | null = null, passive = false, skill: BotSkill = "normal", aimHead = false): PlayerInput {
  const k = SKILL[skill];
  const input = emptyInput(bot.lastInput.seq + 1);
  // Out of rounds with a knife in the other hand: go for the knife.
  const ws = bot.weapon;
  input.slot = ws.ammo[0] === 0 && ws.reserve[0] === 0 && ws.reload === 0 && ws.loadout[1] === "knife" ? 1 : 0;
  input.viewTick = tick;
  let yaw = bot.lastInput.yaw;
  let pitch = bot.lastInput.pitch;
  const rnd = (k: number) => hash01(tick + brain.seed * 7919, k);
  if (!bot.alive) {
    input.yaw = yaw;
    return input;
  }
  const eye: Vec3 = { x: bot.move.pos.x, y: bot.move.pos.y + eyeHeight(bot.move), z: bot.move.pos.z };
  if (passive) return rangeTarget(bot, brain, all, input, tick);

  // Pick the closest visible enemy.
  let target: Player | null = null;
  let bestD = Infinity;
  for (const p of all) {
    if (p === bot || !p.alive || (teams && p.team === bot.team)) continue;
    const chest = { x: p.move.pos.x, y: p.move.pos.y + 1.1, z: p.move.pos.z };
    const d = Math.hypot(chest.x - eye.x, chest.z - eye.z);
    if (d < bestD && d < k.sight && lineOfSight(eye, chest, map.boxes) && !smokeBlocks(eye, chest, smokes)) { bestD = d; target = p; }
  }

  if (target) {
    if (brain.targetId !== target.id) {
      brain.targetId = target.id;
      brain.seenFor = 0;
      brain.aimErrYaw = (rnd(1) < 0.5 ? -1 : 1) * (0.25 + rnd(13) * 0.35) * k.err;
      brain.aimErrPitch = (rnd(2) - 0.3) * 0.3 * k.err;
    }
    brain.seenFor += TICK_SECONDS;
    brain.aimErrYaw *= k.settle;
    brain.aimErrPitch *= k.settle;
    const tp = target.move.pos;
    const aimY = tp.y + (aimHead ? (target.move.crouched ? 1.05 : 1.6) : target.move.crouched ? 0.8 : 1.25);
    const dx = tp.x - eye.x, dz = tp.z - eye.z, dy = aimY - eye.y;
    // Wobble so sustained fire does not laser the target.
    const wobble = Math.sin(tick * 0.21 + brain.seed) * 0.035 * k.err;
    const wantYaw = Math.atan2(-dx, -dz) + brain.aimErrYaw + wobble;
    const wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + brain.aimErrPitch;
    const turn = k.turn * TICK_SECONDS;
    yaw += Math.max(-turn, Math.min(turn, angleDiff(wantYaw, yaw)));
    pitch += Math.max(-turn, Math.min(turn, wantPitch - pitch));
    const onTarget = Math.abs(angleDiff(wantYaw, yaw)) < k.tol && brain.seenFor > k.react && bestD < k.range && target.protectedUntil <= tick / 60;
    const knife = bot.weapon.loadout[bot.weapon.slot] === "knife";
    input.ads = bestD > 12 && !knife;
    // Pulse the trigger so semi-autos fire too.
    brain.fireHeld = onTarget && !(brain.fireHeld && rnd(3) < 0.25);
    input.fire = brain.fireHeld;
    if (--brain.strafeTicks <= 0) { brain.strafe = rnd(4) < 0.5 ? -1 : 1; brain.strafeTicks = 30 + Math.floor(rnd(5) * 50); }
    input.right = brain.strafe;
    input.forward = bestD > 18 ? 1 : bestD < 6 ? -0.5 : 0;
    if (knife) {
      // Close the distance and stab.
      input.forward = 1;
      input.right = 0;
      input.sprint = bestD > 4;
      input.fire = bestD < 2.3 && Math.abs(angleDiff(wantYaw, yaw)) < 0.5;
    }
    // Hard bots crouch-strafe in fights; the rest only now and then.
    input.crouch = rnd(6) < (skill === "hard" ? 0.04 : 0.01);
    // Now and then lob a grenade at someone in mid range.
    if (!knife && bestD > 9 && bestD < 24 && brain.seenFor > 1 && brain.seenFor < 1 + TICK_SECONDS * 1.5 && rnd(14) < 0.35) {
      input.lethal = true;
      pitch = Math.max(pitch, 0.18);
    }
    // On an objective, hold it while fighting; near one, head back to it after the fight.
    const objD = objective ? Math.hypot(objective.x - bot.move.pos.x, objective.z - bot.move.pos.z) : Infinity;
    if (objD < 2.5 && !knife) input.forward = 0;
    // A precise objective (carrying the beacon home, grabbing it) wins over chasing the fight.
    const pushObj = objective && (objD < 14 || ((objective as PreciseGoal).precise && tick >= (brain.detour ?? 0)));
    if (pushObj) brain.goal = { x: objective.x, y: 0, z: objective.z };
    else if (!(brain.detour && tick < brain.detour)) brain.goal = { ...tp };
  } else {
    brain.targetId = null;
    const pos = bot.move.pos;
    // Thrown by a pad: forget the pad and look for a zipline once we land.
    if (!bot.move.grounded && bot.move.vel.y > jumpVelocity() * 1.3 && bot.move.zip < 0) { brain.goal = null; brain.padGoal = false; brain.wantZip = true; }
    if (bot.move.zip >= 0) { brain.goal = null; brain.zipTo = null; }
    if (bot.move.grounded && brain.wantZip) {
      brain.wantZip = false;
      for (const z of map.zips ?? []) {
        for (const [end, other] of [[z.a, z.b], [z.b, z.a]] as const) {
          const under = end.y - ZIP.hang - pos.y;
          if (under > 0.8 && under < 2.6 && Math.hypot(end.x - pos.x, end.z - pos.z) < 12 && rnd(18) < 0.85) {
            brain.goal = { x: end.x, y: pos.y, z: end.z };
            brain.zipTo = { ...other };
          }
        }
      }
    }
    // At a zipline end: face along it and jump into the cable.
    if (brain.zipTo && brain.goal && Math.hypot(brain.goal.x - pos.x, brain.goal.z - pos.z) < 0.9) {
      yaw = Math.atan2(-(brain.zipTo.x - pos.x), -(brain.zipTo.z - pos.z));
      input.jump = bot.move.grounded;
      input.yaw = yaw;
      input.pitch = 0;
      return input;
    }
    const reach = brain.zipTo ? 0.3 : brain.padGoal ? 0.2 : 2;
    // Roam toward the nearest enemy, or a random spawn.
    if (!brain.goal || Math.hypot(brain.goal.x - pos.x, brain.goal.z - pos.z) < reach || rnd(7) < 0.004) {
      brain.padGoal = false;
      brain.zipTo = null;
      const enemies = all.filter((p) => p !== bot && p.alive && (!teams || p.team !== bot.team));
      const pick = enemies[Math.floor(rnd(8) * enemies.length)];
      const spawns = map.spawns.flat();
      brain.goal = pick && rnd(9) < 0.7 ? { ...pick.move.pos } : { ...(spawns[Math.floor(rnd(10) * spawns.length)] ?? { x: 0, y: 0, z: 0 }) };
      // Objective modes: most of the time, play the zone.
      const useObj = objective !== null && rnd(15) < 0.8;
      if (useObj) brain.goal = { x: objective.x + (rnd(16) - 0.5) * 4, y: 0, z: objective.z + (rnd(17) - 0.5) * 4 };
      // Sometimes take a launch pad up to high ground instead.
      const pads = map.pads ?? [];
      if (pads.length && !useObj && rnd(19) < 0.3) {
        const near = [...pads].sort((a, b) => Math.hypot(a.at.x - pos.x, a.at.z - pos.z) - Math.hypot(b.at.x - pos.x, b.at.z - pos.z))[0]!;
        if (Math.abs(near.at.y - pos.y) < 0.5 && Math.hypot(near.at.x - pos.x, near.at.z - pos.z) < 25) { brain.goal = { ...near.at }; brain.padGoal = true; }
      }
    }
    // Touch objectives (a beacon to grab, a base to reach) need the exact spot, not somewhere near it.
    if (objective && (objective as PreciseGoal).precise && !brain.zipTo && !brain.padGoal && tick >= (brain.detour ?? 0)) brain.goal = { x: objective.x, y: 0, z: objective.z };
    // On the ground floor, walk the grid route to the goal rather than straight into whatever is in the way.
    const routed = !brain.zipTo && !brain.padGoal && !bot.move.hook && tick >= (brain.detour ?? 0) && pos.y < 1.5 && brain.goal.y < 1.5;
    const steer = routed ? waypoint(bot, brain, map, brain.goal, tick) : brain.goal;
    const dx = steer.x - bot.move.pos.x, dz = steer.z - bot.move.pos.z;
    const wantYaw = Math.atan2(-dx, -dz);
    const turn = 4 * TICK_SECONDS;
    yaw += Math.max(-turn, Math.min(turn, angleDiff(wantYaw, yaw)));
    pitch *= 0.9;
    input.forward = 1;
    input.sprint = Math.abs(angleDiff(wantYaw, yaw)) < 0.3;
    // Show off: slide now and then while sprinting.
    input.crouch = bot.move.sprinting && rnd(11) < 0.01 ? true : bot.move.slide > 0;
    // Grapple up onto something tall ahead now and then, or when stuck against a wall.
    if (bot.tactical === "grapple" && bot.tacticalN > 0 && bot.move.grounded && !bot.move.hook && rnd(23) < 0.006) {
      // Aim for the highest point the hook can bite: usually a ledge we can mantle from.
      let best: { y: number; pitch: number } | null = null;
      for (const pt of [0.35, 0.55, 0.75, 0.95, 1.15]) {
        const at = grappleTarget(bot.move, yaw, pt, map.boxes);
        // Far enough to build speed, so the hook carries us up and over the edge.
        if (at && at.y > bot.move.pos.y + 2.5 && Math.hypot(at.x - bot.move.pos.x, at.z - bot.move.pos.z) > 3 && (!best || at.y > best.y)) best = { y: at.y, pitch: pt };
      }
      // Commit to the climb: no grid routing until it is done.
      if (best) { input.tactical = true; pitch = best.pitch; brain.detour = tick + 150; }
    }
  }

  // Unstick: jump/mantle when blocked, then pick a new goal.
  const moved = Math.hypot(bot.move.pos.x - brain.lastPos.x, bot.move.pos.z - brain.lastPos.z);
  brain.lastPos = { ...bot.move.pos };
  if (input.forward > 0 && moved < 0.02) brain.stuckTicks++;
  else brain.stuckTicks = Math.max(0, brain.stuckTicks - 1);
  if (brain.stuckTicks > 10) input.jump = tick % 20 < 10;
  if (brain.stuckTicks > 45) {
    brain.goal = null;
    brain.stuckTicks = 0;
    const turn = Math.PI / 2 * (rnd(12) < 0.5 ? 1 : -1);
    yaw += turn;
    // Blocked on the way to a precise objective: side-step around the obstacle for a moment.
    if (objective && (objective as PreciseGoal).precise) {
      brain.detour = tick + 70;
      brain.goal = { x: bot.move.pos.x - Math.sin(yaw) * 7, y: 0, z: bot.move.pos.z - Math.cos(yaw) * 7 };
    }
  }

  input.yaw = yaw;
  input.pitch = Math.max(-1.4, Math.min(1.4, pitch));
  void forwardXZ; void PLAYER; void MAPS;
  return input;
}

/** Firing range dummy: faces the nearest human and strafes, crouches and hops in a pattern. Never shoots. */
function rangeTarget(bot: Player, brain: BotBrain, all: Player[], input: PlayerInput, tick: number): PlayerInput {
  let near: Player | null = null, best = Infinity;
  for (const p of all) {
    if (p.bot || !p.alive) continue;
    const d = Math.hypot(p.move.pos.x - bot.move.pos.x, p.move.pos.z - bot.move.pos.z);
    if (d < best) { best = d; near = p; }
  }
  input.yaw = near ? Math.atan2(-(near.move.pos.x - bot.move.pos.x), -(near.move.pos.z - bot.move.pos.z)) : bot.lastInput.yaw;
  // Each dummy has its own rhythm so they don't move in lockstep.
  const t = tick / 60 + brain.seed * 3.1;
  const phase = Math.floor(t / 1.6) % 4;
  input.right = phase === 0 ? 1 : phase === 2 ? -1 : 0;
  input.crouch = phase === 3 && brain.seed % 2 === 0;
  input.jump = phase === 1 && Math.floor(t * 10) % 16 === 0 && brain.seed % 3 === 0;
  return input;
}
