import type { Box } from "./map.ts";
import type { Vec3 } from "./math.ts";
import { collidesAny } from "./physics.ts";
import { MOVE } from "./tuning.ts";

/** Throwables and traps. Lethal on G, tactical on Q. Original names. */
export type LethalId = "shard" | "limpet" | "snare" | "talon";
export type TacticalId = "fog" | "daze" | "tesla" | "grapple";
export type GearId = LethalId | TacticalId;

export interface Gear {
  id: GearId;
  name: string;
  slot: "lethal" | "tactical";
  blurb: string;
  /** Throw speed (m/s). Traps are tossed gently. */
  speed: number;
  /** Seconds after landing (traps: after arming and triggering) before it goes off. */
  fuse: number;
  /** Fuse starts at throw instead of landing. */
  fuseOnThrow?: boolean;
  sticks?: boolean;
  /** Trap: arms after landing and waits for an enemy within triggerRadius. */
  trap?: { arm: number; triggerRadius: number };
  /** Explosion: radius and damage at the centre. */
  blast?: { radius: number; damage: number };
  /** Smoke screen radius and how long it lasts. */
  smoke?: { radius: number; duration: number };
  /** Kills whoever it hits in flight; after it sticks, it waits `fuse` seconds for its owner to pick it back up. */
  impact?: { damage: number };
  /** Stun: radius, seconds of slow at the centre, and damage. */
  stun?: { radius: number; seconds: number; damage: number };
}

export const GEAR: Record<GearId, Gear> = {
  shard: { id: "shard", name: "Shard Grenade", slot: "lethal", blurb: "Bouncing frag, 2.2 s fuse from the throw.",
    speed: 17, fuse: 2.2, fuseOnThrow: true, blast: { radius: 6.5, damage: 175 } },
  limpet: { id: "limpet", name: "Limpet Charge", slot: "lethal", blurb: "Sticks to the first thing it hits, then blows.",
    speed: 15, fuse: 1.4, sticks: true, blast: { radius: 4.5, damage: 190 } },
  snare: { id: "snare", name: "Snare Mine", slot: "lethal", blurb: "Trap. Arms on the ground and bites the first enemy close by.",
    speed: 6, fuse: 0.35, trap: { arm: 1.2, triggerRadius: 2.6 }, blast: { radius: 4, damage: 165 } },
  talon: { id: "talon", name: "Talon Knife", slot: "lethal", blurb: "Thrown knife. One hit kills. Walk over it to pick it back up.",
    speed: 30, fuse: 20, sticks: true, impact: { damage: 999 } },
  fog: { id: "fog", name: "Fog Canister", slot: "tactical", blurb: "Thick smoke for 9 s. Blocks sight, not bullets.",
    speed: 15, fuse: 1.0, smoke: { radius: 5.5, duration: 9 } },
  daze: { id: "daze", name: "Daze Charge", slot: "tactical", blurb: "Slows movement and aim of anyone caught in it.",
    speed: 16, fuse: 1.3, fuseOnThrow: true, stun: { radius: 7, seconds: 3, damage: 5 } },
  tesla: { id: "tesla", name: "Tesla Snare", slot: "tactical", blurb: "Trap. Shocks and slows enemies who walk over it.",
    speed: 6, fuse: 0.1, trap: { arm: 1.0, triggerRadius: 2.2 }, stun: { radius: 3.5, seconds: 3.5, damage: 30 } },
  grapple: { id: "grapple", name: "Grapple Hook", slot: "tactical", blurb: "Fire at a wall or ledge and reel yourself in. Jump to let go.",
    speed: 0, fuse: 0 },
};

export const LETHAL_IDS: LethalId[] = ["shard", "limpet", "snare", "talon"];
export const TACTICAL_IDS: TacticalId[] = ["fog", "daze", "tesla", "grapple"];

/** Something thrown or placed, simulated by the server and drawn by clients. */
export interface Projectile {
  id: number;
  gear: GearId;
  owner: string;
  team: number;
  pos: Vec3;
  vel: Vec3;
  /** Seconds until it goes off; Infinity until the fuse starts. */
  fuse: number;
  landed: boolean;
  /** Traps: seconds until armed, then waiting for a target. */
  arm: number;
  triggered: boolean;
}

const R = 0.09;
const box = (p: Vec3) => ({ min: { x: p.x - R, y: p.y - R, z: p.z - R }, max: { x: p.x + R, y: p.y + R, z: p.z + R } });

/** Gravity, bounces and sticking. Returns true on the tick it first lands or sticks. */
export function stepProjectile(p: Projectile, dt: number, boxes: readonly Box[]): boolean {
  const g = GEAR[p.gear];
  if (p.landed && (g.sticks || g.trap)) return false;
  p.vel.y -= MOVE.gravity * dt;
  let onFloor = false;
  for (const axis of ["x", "y", "z"] as const) {
    const before = p.pos[axis];
    p.pos[axis] += p.vel[axis] * dt;
    const floor = axis === "y" && p.pos.y < R;
    if (!floor && !collidesAny(box(p.pos), boxes)) continue;
    p.pos[axis] = floor ? R : before;
    if (g.sticks) {
      p.vel = { x: 0, y: 0, z: 0 };
      p.landed = true;
      return true;
    }
    if (axis === "y" && p.vel.y < 0) onFloor = true;
    p.vel[axis] *= -0.35;
  }
  if (onFloor) {
    p.vel.x *= 0.75;
    p.vel.z *= 0.75;
    if (Math.abs(p.vel.y) < 1.5) p.vel.y = 0;
    if (!p.landed && (g.trap || Math.hypot(p.vel.x, p.vel.z) < 0.5)) {
      p.landed = true;
      if (g.trap) p.vel = { x: 0, y: 0, z: 0 };
      return true;
    }
  }
  return false;
}

/** The first point along a-b inside the box (grown by pad), as a fraction 0..1, or null. */
export function segmentHitsBox(a: Vec3, b: Vec3, min: Vec3, max: Vec3, pad = 0): number | null {
  let t0 = 0, t1 = 1;
  for (const k of ["x", "y", "z"] as const) {
    const d = b[k] - a[k], lo = min[k] - pad, hi = max[k] + pad;
    if (Math.abs(d) < 1e-9) { if (a[k] < lo || a[k] > hi) return null; continue; }
    let ta = (lo - a[k]) / d, tb = (hi - a[k]) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Start state for a throw from the eye along dir, inheriting some of the thrower's velocity. */
export function throwFrom(id: number, gear: GearId, owner: string, team: number, eye: Vec3, dir: Vec3, ownerVel: Vec3): Projectile {
  const g = GEAR[gear];
  const up = g.trap ? 1.5 : g.impact ? 1 : 3;
  return {
    id, gear, owner, team,
    pos: { x: eye.x + dir.x * 0.4, y: eye.y + dir.y * 0.4 - 0.1, z: eye.z + dir.z * 0.4 },
    vel: { x: dir.x * g.speed + ownerVel.x * 0.5, y: dir.y * g.speed + up, z: dir.z * g.speed + ownerVel.z * 0.5 },
    fuse: g.fuseOnThrow ? g.fuse : Infinity,
    landed: false,
    arm: g.trap?.arm ?? 0,
    triggered: false,
  };
}

export interface SmokeCloud { at: Vec3; radius: number; until: number }

/** Does the segment a-b pass through any smoke cloud? */
export function smokeBlocks(a: Vec3, b: Vec3, clouds: readonly SmokeCloud[]): boolean {
  for (const c of clouds) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((c.at.x - a.x) * dx + (c.at.y - a.y) * dy + (c.at.z - a.z) * dz) / len2));
    const px = a.x + dx * t - c.at.x, py = a.y + dy * t - c.at.y, pz = a.z + dz * t - c.at.z;
    if (px * px + py * py * 0.5 + pz * pz < c.radius * c.radius * 0.8) return true;
  }
  return false;
}
