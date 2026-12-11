import type { Box } from "./map.ts";
import type { Vec3 } from "./math.ts";

export interface Aabb { min: Vec3; max: Vec3 }

export function playerAabb(pos: Vec3, radius: number, height: number): Aabb {
  return {
    min: { x: pos.x - radius, y: pos.y, z: pos.z - radius },
    max: { x: pos.x + radius, y: pos.y + height, z: pos.z + radius },
  };
}

export function overlaps(a: Aabb, b: Aabb, eps = 1e-6): boolean {
  return (
    a.min.x < b.max.x - eps && a.max.x > b.min.x + eps &&
    a.min.y < b.max.y - eps && a.max.y > b.min.y + eps &&
    a.min.z < b.max.z - eps && a.max.z > b.min.z + eps
  );
}

export function collidesAny(box: Aabb, boxes: readonly Box[]): boolean {
  for (const b of boxes) if (overlaps(box, b)) return true;
  return false;
}

export interface MoveResult {
  pos: Vec3;
  hitX: boolean;
  hitZ: boolean;
  hitFloor: boolean;
  hitCeil: boolean;
}

/**
 * Move an upright box by (dx, dy, dz), one axis at a time, stopping at map
 * geometry. Steps are small at 60 Hz so tunnelling is not a concern for
 * boxes thicker than ~0.3 m. The ground plane is y = 0.
 */
export function moveAndCollide(
  pos: Vec3, dx: number, dy: number, dz: number,
  radius: number, height: number, boxes: readonly Box[],
): MoveResult {
  const p = { ...pos };
  let hitX = false, hitZ = false, hitFloor = false, hitCeil = false;

  // Y first so standing on things is stable.
  p.y += dy;
  if (p.y <= 0) { p.y = 0; hitFloor = dy <= 0; }
  for (const b of boxes) {
    const a = playerAabb(p, radius, height);
    if (!overlaps(a, b)) continue;
    if (dy <= 0) { p.y = b.max.y; hitFloor = true; } else { p.y = b.min.y - height; hitCeil = true; }
  }

  p.x += dx;
  for (const b of boxes) {
    const a = playerAabb(p, radius, height);
    if (!overlaps(a, b)) continue;
    p.x = dx > 0 ? b.min.x - radius : b.max.x + radius;
    hitX = true;
  }

  p.z += dz;
  for (const b of boxes) {
    const a = playerAabb(p, radius, height);
    if (!overlaps(a, b)) continue;
    p.z = dz > 0 ? b.min.z - radius : b.max.z + radius;
    hitZ = true;
  }

  return { pos: p, hitX, hitZ, hitFloor, hitCeil };
}

/** True when there is support within `eps` below the feet. */
export function onGround(pos: Vec3, radius: number, boxes: readonly Box[], eps = 0.02): boolean {
  if (pos.y <= eps) return true;
  const probe: Aabb = {
    min: { x: pos.x - radius, y: pos.y - eps, z: pos.z - radius },
    max: { x: pos.x + radius, y: pos.y, z: pos.z + radius },
  };
  for (const b of boxes) if (overlaps(probe, b, 1e-7)) return true;
  return false;
}

/** Ray vs AABB (slab test). Returns distance along the ray or null. */
export function rayAabb(o: Vec3, d: Vec3, b: Aabb, maxT: number): number | null {
  let tmin = 0, tmax = maxT;
  for (const ax of ["x", "y", "z"] as const) {
    const inv = 1 / d[ax];
    let t1 = (b.min[ax] - o[ax]) * inv;
    let t2 = (b.max[ax] - o[ax]) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (Number.isNaN(t1) || Number.isNaN(t2)) {
      if (o[ax] < b.min[ax] || o[ax] > b.max[ax]) return null;
      continue;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}

/** Distance to the first map surface along a ray (ground included), or maxT. */
export function rayWorld(o: Vec3, d: Vec3, boxes: readonly Box[], maxT: number): number {
  let best = maxT;
  if (d.y < 0) {
    const t = -o.y / d.y;
    if (t >= 0 && t < best) best = t;
  }
  for (const b of boxes) {
    const t = rayAabb(o, d, b, best);
    if (t !== null && t < best) best = t;
  }
  return best;
}
