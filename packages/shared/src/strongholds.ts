import type { GameMap } from "./map.ts";
import { HOTZONE, clear, hotzonePoints } from "./hotzone.ts";

/** Strongholds: three capture points, A near team 0, B in the middle, C near team 1. */
export const STRONGHOLD = {
  radius: 3.5,
  /** Seconds for one player to swing a point from neutral to captured. */
  capSeconds: 5,
  /** Each extra capturer adds this much speed, up to three players. */
  extraPerPlayer: 0.5,
  /** Players this far above the ground plane do not count. */
  maxHeight: HOTZONE.maxHeight,
  /** Team points per held point, per second. */
  pointsPerSecond: 1,
  /** Personal score for a capture and for a neutralize. */
  captureScore: 150,
  neutralScore: 50,
} as const;

export interface FlagState {
  x: number;
  z: number;
  r: number;
  label: "A" | "B" | "C";
  /** -1 neutral, 0 or 1 held by that team. */
  owner: number;
  /** Capture progress from -1 (team 1) through 0 (neutral) to 1 (team 0). */
  prog: number;
  /** True while both teams stand on it. */
  contested: boolean;
}

/** Signed direction a team pushes progress: team 0 up, team 1 down. */
const dir = (team: number) => (team === 0 ? 1 : -1);

/**
 * One step of a point. teamsInside are the teams of the living players on it.
 * Returns "captured" or "neutral" when ownership changes this step.
 */
export function stepFlag(f: FlagState, teamsInside: readonly number[], dt: number): "captured" | "neutral" | null {
  const n0 = teamsInside.filter((t) => t === 0).length, n1 = teamsInside.filter((t) => t === 1).length;
  f.contested = n0 > 0 && n1 > 0;
  const before = f.owner;
  if (f.contested) return null;
  const team = n0 > 0 ? 0 : n1 > 0 ? 1 : -1;
  if (team === -1) {
    // Left alone, a half-taken point drifts back to whoever holds it.
    const rest = f.owner === -1 ? 0 : dir(f.owner);
    const step = (dt / STRONGHOLD.capSeconds) * 0.5;
    f.prog = f.prog < rest ? Math.min(rest, f.prog + step) : Math.max(rest, f.prog - step);
    return null;
  }
  const count = Math.min(3, team === 0 ? n0 : n1);
  const rate = (1 + STRONGHOLD.extraPerPlayer * (count - 1)) / STRONGHOLD.capSeconds;
  const d = dir(team);
  f.prog = Math.max(-1, Math.min(1, f.prog + d * rate * dt));
  // An enemy point flips to neutral once its progress crosses the middle.
  if (f.owner !== -1 && f.owner !== team && Math.sign(f.prog) !== dir(f.owner)) f.owner = -1;
  if (f.prog * d >= 1) f.owner = team;
  if (f.owner === before) return null;
  return f.owner === -1 ? "neutral" : "captured";
}

function mean(pts: ReadonlyArray<{ x: number; z: number }>) {
  const n = Math.max(1, pts.length);
  return { x: pts.reduce((s, p) => s + p.x, 0) / n, z: pts.reduce((s, p) => s + p.z, 0) / n };
}

/**
 * The three points for a map, A, B, C. A and C are a mirrored pair lined up with the spawns
 * (A on team 0's side) and B is open ground at, or as near as possible to, the centre.
 */
export function strongholdPoints(map: GameMap): Array<{ x: number; z: number; label: "A" | "B" | "C" }> {
  const r = STRONGHOLD.radius;
  const s0 = mean(map.spawns[0] ?? []), s1 = mean(map.spawns[1] ?? []);
  const ax = s0.x - s1.x, az = s0.z - s1.z, al = Math.hypot(ax, az) || 1;
  const ux = ax / al, uz = az / al;
  // B: open ground on the centre line across the spawn axis, as near the middle as it can be.
  let b: { x: number; z: number } | null = null;
  search: for (let s = 0; s <= 12; s++) {
    for (const side of s === 0 ? [1] : [1, -1]) {
      for (const u of [0, 0.8, -0.8, 1.6, -1.6]) {
        const x = -uz * s * 0.8 * side + ux * u, z = ux * s * 0.8 * side + uz * u;
        if (clear(map, x, z, r)) { b = { x, z }; break search; }
      }
    }
  }
  b ??= hotzonePoints(map)[0]!;
  b = { x: Math.round(b.x * 10) / 10, z: Math.round(b.z * 10) / 10 };
  // A and C: a mirrored pair along the spawn axis, about halfway out to the spawns.
  const reach = Math.min(map.half * 0.6, (al / 2) * 0.75);
  let a: { x: number; z: number } | null = null;
  find: for (let ring = 0; ring <= 10; ring++) {
    const steps = Math.max(1, ring * 8);
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const x = ux * reach + Math.cos(ang) * ring * 1.2, z = uz * reach + Math.sin(ang) * ring * 1.2;
      const far = Math.hypot(x - b.x, z - b.z) > r * 2.6 && Math.hypot(-x - b.x, -z - b.z) > r * 2.6;
      if (far && clear(map, x, z, r) && clear(map, -x, -z, r)) { a = { x, z }; break find; }
    }
  }
  a ??= { x: ux * reach, z: uz * reach };
  a = { x: Math.round(a.x * 10) / 10, z: Math.round(a.z * 10) / 10 };
  return [
    { x: a.x, z: a.z, label: "A" },
    { x: b.x, z: b.z, label: "B" },
    { x: -a.x || 0, z: -a.z || 0, label: "C" },
  ];
}
