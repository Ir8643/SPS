import type { Box } from "./map.ts";
import type { Vec3 } from "./math.ts";
import { rayAabb, rayWorld, type Aabb } from "./physics.ts";
import { PLAYER } from "./tuning.ts";

export type HitZone = "head" | "chest" | "legs";
export const ZONE_MULT: Record<HitZone, number> = { head: 1.5, chest: 1.0, legs: 0.9 };

export interface Target {
  id: string;
  pos: Vec3;
  /** Current collision height (crouched or standing). */
  height: number;
}

export function hitboxes(t: Target): Array<{ zone: HitZone; box: Aabb }> {
  const r = PLAYER.radius;
  const h = t.height;
  const head = 0.32;
  const legs = h * 0.45;
  const p = t.pos;
  return [
    { zone: "head", box: { min: { x: p.x - 0.17, y: p.y + h - head, z: p.z - 0.17 }, max: { x: p.x + 0.17, y: p.y + h, z: p.z + 0.17 } } },
    { zone: "chest", box: { min: { x: p.x - r, y: p.y + legs, z: p.z - r }, max: { x: p.x + r, y: p.y + h - head, z: p.z + r } } },
    { zone: "legs", box: { min: { x: p.x - r * 0.8, y: p.y, z: p.z - r * 0.8 }, max: { x: p.x + r * 0.8, y: p.y + legs, z: p.z + r * 0.8 } } },
  ];
}

export interface RayHit {
  id: string | null;
  zone: HitZone | null;
  distance: number;
  point: Vec3;
}

/** Trace a ray against players and the map; returns the first thing hit. */
export function traceShot(origin: Vec3, dir: Vec3, targets: readonly Target[], boxes: readonly Box[], maxDist: number): RayHit {
  const wall = rayWorld(origin, dir, boxes, maxDist);
  let best: RayHit = { id: null, zone: null, distance: wall, point: at(origin, dir, wall) };
  for (const t of targets) {
    for (const hb of hitboxes(t)) {
      const d = rayAabb(origin, dir, hb.box, best.distance);
      if (d !== null && d < best.distance) best = { id: t.id, zone: hb.zone, distance: d, point: at(origin, dir, d) };
    }
  }
  return best;
}

export const at = (o: Vec3, d: Vec3, t: number): Vec3 => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });

/** Clear line of sight between two points through the map. */
export function lineOfSight(a: Vec3, b: Vec3, boxes: readonly Box[]): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  const d = { x: dx / len, y: dy / len, z: dz / len };
  return rayWorld(a, d, boxes, len) >= len - 1e-3;
}
