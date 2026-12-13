import type { Box } from "./map.ts";
import { rayWorld } from "./physics.ts";
import type { Vec3 } from "./math.ts";

/** Sprays: tag a surface with your calling card emblem. */
export const SPRAY = { reach: 4, cooldown: 8, size: 1.1 } as const;

/** Where a spray lands: the first surface along the look ray within reach, and its outward face normal. */
export function sprayHit(eye: Vec3, dir: Vec3, boxes: readonly Box[], reach: number = SPRAY.reach): { at: Vec3; n: Vec3 } | null {
  const t = rayWorld(eye, dir, boxes, reach);
  if (t >= reach) return null;
  const at = { x: eye.x + dir.x * t, y: eye.y + dir.y * t, z: eye.z + dir.z * t };
  if (at.y < 1e-3 && dir.y < 0) return { at: { ...at, y: 0 }, n: { x: 0, y: 1, z: 0 } };
  // Find the face we hit: the box whose surface holds the point, and its nearest side.
  let best: { d: number; n: Vec3 } | null = null;
  const eps = 1e-3;
  for (const b of boxes) {
    if (at.x < b.min.x - eps || at.x > b.max.x + eps || at.y < b.min.y - eps || at.y > b.max.y + eps || at.z < b.min.z - eps || at.z > b.max.z + eps) continue;
    const faces: Array<[number, Vec3]> = [
      [Math.abs(at.x - b.min.x), { x: -1, y: 0, z: 0 }], [Math.abs(at.x - b.max.x), { x: 1, y: 0, z: 0 }],
      [Math.abs(at.y - b.min.y), { x: 0, y: -1, z: 0 }], [Math.abs(at.y - b.max.y), { x: 0, y: 1, z: 0 }],
      [Math.abs(at.z - b.min.z), { x: 0, y: 0, z: -1 }], [Math.abs(at.z - b.max.z), { x: 0, y: 0, z: 1 }],
    ];
    for (const [d, n] of faces) {
      // Only faces that look back at the sprayer.
      if (n.x * dir.x + n.y * dir.y + n.z * dir.z >= 0) continue;
      if (!best || d < best.d) best = { d, n };
    }
  }
  return best ? { at, n: best.n } : null;
}
