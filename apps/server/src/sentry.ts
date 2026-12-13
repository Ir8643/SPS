import { STREAKS, TICK_SECONDS, dist, lineOfSight, smokeBlocks, type Box, type SmokeCloud, type Vec3 } from "@sps/shared";

export interface Sentry { id: number; pos: Vec3; yaw: number; team: number; ownerId: string; until: number; nextShot: number }
export interface SentryTarget { id: string; team: number; pos: Vec3; alive: boolean }

/**
 * One tick of a turret: pick the nearest enemy it can see, turn toward it, and say whether it fires.
 * Pure so it can be tested without a match.
 */
export function aimSentry<T extends SentryTarget>(s: Sentry, targets: Iterable<T>, teams: boolean, boxes: readonly Box[], smokes: readonly SmokeCloud[]): { target: T; d: number; fire: boolean } | null {
  const def = STREAKS.sentry;
  const head = { x: s.pos.x, y: s.pos.y + def.height, z: s.pos.z };
  let target: T | null = null, best: number = def.range;
  for (const v of targets) {
    if (!v.alive || v.id === s.ownerId || (teams && v.team === s.team)) continue;
    const chest = { x: v.pos.x, y: v.pos.y + 1.1, z: v.pos.z };
    const d = dist(head, chest);
    if (d < best && lineOfSight(head, chest, boxes) && !smokeBlocks(head, chest, smokes)) { best = d; target = v; }
  }
  if (!target) return null;
  const want = Math.atan2(-(target.pos.x - head.x), -(target.pos.z - head.z));
  let diff = want - s.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const turn = def.turn * TICK_SECONDS;
  s.yaw += Math.max(-turn, Math.min(turn, diff));
  return { target, d: best, fire: Math.abs(diff) <= 0.1 };
}
