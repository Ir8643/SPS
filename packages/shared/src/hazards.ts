import type { GameMap } from "./map.ts";
import type { Vec3 } from "./math.ts";
import { PROP_BOUNDS, propScale } from "./props.ts";

/** Props that blow up when shot. */
const EXPLOSIVE = new Set(["props:ExplodingBarrel", "props:GasTank"]);
export const BARREL = { hp: 60, radius: 5, damage: 150, respawn: 25 } as const;

export interface Barrel { prop: number; center: Vec3; half: Vec3 }

/** Explosive props in a map, by prop index. */
export function mapBarrels(map: GameMap): Barrel[] {
  const out: Barrel[] = [];
  (map.props ?? []).forEach((p, i) => {
    if (!EXPLOSIVE.has(p.id)) return;
    const b = PROP_BOUNDS[p.id] as readonly number[];
    const s = propScale(p);
    const hx = ((b[3]! - b[0]!) / 2) * s, hy = ((b[4]! - b[1]!) / 2) * s, hz = ((b[5]! - b[2]!) / 2) * s;
    out.push({ prop: i, center: { x: p.x, y: (p.y ?? 0) + hy, z: p.z }, half: { x: hx, y: hy, z: hz } });
  });
  return out;
}

/** Is a point on or just inside a barrel's bounds? */
export function pointOnBarrel(pt: Vec3, b: Barrel, pad = 0.15): boolean {
  return Math.abs(pt.x - b.center.x) <= b.half.x + pad && Math.abs(pt.y - b.center.y) <= b.half.y + pad && Math.abs(pt.z - b.center.z) <= b.half.z + pad;
}

/** Ground areas that hurt: fire pits and live rails. */
export interface Zone {
  kind: "fire" | "shock";
  min: { x: number; z: number };
  max: { x: number; z: number };
  /** Damage per second while standing in it. */
  dps: number;
  /** Height of the floor the zone sits on. */
  y?: number;
}

export function inZone(pos: Vec3, z: Zone): boolean {
  return pos.x >= z.min.x && pos.x <= z.max.x && pos.z >= z.min.z && pos.z <= z.max.z && pos.y <= (z.y ?? 0) + 0.25;
}

export const ZONE_NAMES: Record<Zone["kind"], string> = { fire: "Fire", shock: "Live rail" };
