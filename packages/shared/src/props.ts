import type { Box } from "./map.ts";
import { PROP_BOUNDS, type PropId } from "./props.gen.ts";

export { PROP_BOUNDS, type PropId };

/** A premade model placed in a map. Collision comes from its bounds, so the server never loads meshes. */
export interface Prop {
  id: PropId;
  x: number;
  z: number;
  y?: number;
  /** Quarter turns around the vertical axis. */
  rot?: number;
  /** Uniform scale. Defaults per pack (see PACK_SCALE). */
  s?: number;
}

/** Models from each pack are authored at different scales; these bring them to a 1.8 m player. */
export const PACK_SCALE = { props: 1.25, city: 5, guns: 1 } as const;

/** Local collider overrides, for models whose bounds would be unfair (tree canopies, lamp arms). Empty = no collision. */
type Aabb = readonly [number, number, number, number, number, number];
const COLLIDERS: Partial<Record<PropId, Aabb[]>> = {
  "props:Tree_1": [[-0.3, 0, -0.3, 0.3, 4, 0.3]],
  "props:Tree_2": [[-0.3, 0, -0.3, 0.3, 4, 0.3]],
  "props:Tree_3": [[-0.3, 0, -0.3, 0.3, 4, 0.3]],
  "props:Tree_4": [[-0.3, 0, -0.3, 0.3, 4, 0.3]],
  "props:StreetLight": [[-0.2, 0, -0.2, 0.2, 5.6, 0.2]],
  "city:streetlight": [[-0.04, 0, -0.03, 0.03, 0.96, 0.03]],
  "props:Pallet": [],
  "props:Pallet_Broken": [],
  "props:WoodPlanks": [],
  "props:Debris_Pile": [],
  "city:base": [],
  "city:road_straight": [],
  "city:firehydrant": [],
  "city:bush": [],
};

export const packOf = (id: PropId) => id.split(":")[0] as keyof typeof PACK_SCALE;
export const propScale = (p: Prop) => p.s ?? PACK_SCALE[packOf(p.id)];

/** Rotate a local point by quarter turns the same way three.js rotation.y = rot * PI/2 does. */
function rotXZ(x: number, z: number, rot: number): [number, number] {
  switch (((rot % 4) + 4) % 4) {
    case 1: return [z, -x];
    case 2: return [-x, -z];
    case 3: return [-z, x];
    default: return [x, z];
  }
}

export function propColliders(p: Prop): Box[] {
  const s = propScale(p);
  const locals: readonly Aabb[] = COLLIDERS[p.id] ?? [PROP_BOUNDS[p.id] as Aabb];
  return locals.map(([x0, y0, z0, x1, y1, z1]) => {
    const a = rotXZ(x0 * s, z0 * s, p.rot ?? 0), b = rotXZ(x1 * s, z1 * s, p.rot ?? 0);
    const y = p.y ?? 0;
    return {
      min: { x: p.x + Math.min(a[0], b[0]), y: y + Math.max(0, y0) * s, z: p.z + Math.min(a[1], b[1]) },
      max: { x: p.x + Math.max(a[0], b[0]), y: y + y1 * s, z: p.z + Math.max(a[1], b[1]) },
      kind: "prop",
    };
  });
}

/** Point-mirror placements through the map center so both teams get the same layout. */
export const mirrorProps = (list: Prop[]): Prop[] => [...list, ...list.map((p) => ({ ...p, x: -p.x, z: -p.z, rot: (p.rot ?? 0) + 2 }))];

/** Top of a prop, for stacking. */
export const propTop = (p: Prop) => (p.y ?? 0) + (PROP_BOUNDS[p.id][4] as number) * propScale(p);
