import type { Mutator, ModeId } from "./modes.ts";
import type { Vec3 } from "./math.ts";
import { weapon, type WeaponId } from "./weapons.ts";

/** Dropped guns: the dead leave their gun behind; walk up and press use to swap. */
export const DROP = {
  /** How close (horizontal metres) you must be to pick one up. */
  reach: 1.8,
  /** Seconds a dropped gun stays. */
  life: 30,
  /** Most guns on the floor at once; the oldest goes first. */
  max: 10,
} as const;

export interface DropState {
  id: number;
  w: WeaponId;
  p: [number, number, number];
}

/** Modes where everyone carries their own loadout, so swapping guns makes sense. */
const DROP_MODES: readonly ModeId[] = ["tdm", "ffa", "hotzone", "harvest", "strongholds", "relay", "slipstream", "elimination"];

export function dropsOn(mode: ModeId, mutator: Mutator = "none"): boolean {
  return DROP_MODES.includes(mode) && mutator !== "snipers" && mutator !== "pistols";
}

/** A gun worth dropping: knives and the like stay with their owner. */
export const droppable = (id: WeaponId) => weapon(id).cls !== "melee";

/** The closest drop within reach of pos (same floor, roughly), or null. */
export function nearestDrop<T extends { p: [number, number, number] }>(drops: readonly T[], pos: Vec3, reach: number = DROP.reach): T | null {
  let best: T | null = null, bd = reach;
  for (const d of drops) {
    if (Math.abs(d.p[1] - pos.y) > 1.6) continue;
    const dist = Math.hypot(d.p[0] - pos.x, d.p[2] - pos.z);
    if (dist < bd) { bd = dist; best = d; }
  }
  return best;
}
