import type { GameMap } from "./map.ts";
import { inZone } from "./hazards.ts";

/** Hotzone: one capture circle that moves around the map on a timer. */
export const HOTZONE = {
  radius: 4,
  /** Seconds before the zone moves. */
  moveEvery: 60,
  /** Team points per second while held alone. */
  pointsPerSecond: 1,
  /** Personal score per second inside a held zone. */
  playerScore: 10,
  /** Players this far above the ground plane do not count (rooftops). */
  maxHeight: 3,
} as const;

export interface ZoneState {
  x: number;
  z: number;
  r: number;
  /** -1 empty, 0 or 1 held by that team, 2 contested. */
  owner: number;
  /** Seconds until the zone moves. */
  next: number;
}

/** True when a circle of radius r at (x, z) is open ground: no low box in it and no hazard. */
export function clear(map: GameMap, x: number, z: number, r: number): boolean {
  if (Math.abs(x) > map.half - r - 1 || Math.abs(z) > map.half - r - 1) return false;
  for (const b of map.boxes) {
    if (b.min.y > 2) continue;
    const cx = Math.max(b.min.x, Math.min(x, b.max.x)), cz = Math.max(b.min.z, Math.min(z, b.max.z));
    if (Math.hypot(cx - x, cz - z) < r * 0.6) return false;
  }
  for (const zn of map.zones ?? []) if (inZone({ x, y: 0, z }, zn) || inZone({ x: x + r * 0.5, y: 0, z }, zn) || inZone({ x: x - r * 0.5, y: 0, z }, zn)) return false;
  return true;
}

/**
 * Deterministic capture points for a map. Maps are point-symmetric, so points come in
 * mirrored pairs (plus the centre when it is open) and neither team gets a closer zone.
 */
export function hotzonePoints(map: GameMap): Array<{ x: number; z: number }> {
  const h = map.half, r = HOTZONE.radius;
  const out: Array<{ x: number; z: number }> = [];
  const add = (x: number, z: number) => {
    const p = { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
    if (!out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < r * 2.5)) out.push(p);
  };
  if (clear(map, 0, 0, r)) add(0, 0);
  const seeds = [[h * 0.45, 0], [0, h * 0.32], [h * 0.4, h * 0.4], [h * 0.25, -h * 0.2], [h * 0.6, h * 0.25]];
  for (const [sx, sz] of seeds) {
    let found = false;
    for (let ring = 0; ring <= 8 && !found; ring++) {
      const steps = Math.max(1, ring * 8);
      for (let i = 0; i < steps && !found; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = sx! + Math.cos(a) * ring * 1.5, z = sz! + Math.sin(a) * ring * 1.5;
        if (Math.hypot(x, z) > r * 1.5 && clear(map, x, z, r) && clear(map, -x, -z, r)) {
          const before = out.length;
          add(x, z);
          if (out.length > before) add(-x, -z);
          found = true;
        }
      }
    }
  }
  return out.length ? out : [{ x: 0, z: 0 }];
}

/** Who holds the zone given the teams of the living players inside it. */
export function zoneOwner(teamsInside: readonly number[]): number {
  const set = new Set(teamsInside);
  if (set.size === 0) return -1;
  if (set.size > 1) return 2;
  return [...set][0]!;
}
