import type { Vec3 } from "./math.ts";
import { MOVE } from "./tuning.ts";
import { mirrorProps, propColliders, type Prop } from "./props.ts";
import type { Zone } from "./hazards.ts";

export interface Box {
  min: Vec3;
  max: Vec3;
  /** Visual material hint for the client. */
  kind?: "wall" | "cover" | "crate" | "container" | "platform" | "floor" | "prop";
  color?: number;
}

export interface GameMap {
  id: MapId;
  name: string;
  /** Half-extent of the square play area in meters. */
  half: number;
  boxes: Box[];
  spawns: Vec3[][]; // [team0, team1]
  sky: number;
  ground: number;
  /** Premade models placed in the map; their colliders are already in boxes. */
  props?: Prop[];
  /** Ground hazards. */
  zones?: Zone[];
  /** Ziplines: jump into the cable to ride it. */
  zips?: Zip[];
  /** Launch pads: step on one to be thrown to its landing spot. */
  pads?: Pad[];
  /** Credit line shown in the lobby for maps built from premade kits. */
  credit?: string;
  /** Parkour course: the start spot, then checkpoint ring centres in order; the last one is the finish. */
  course?: Vec3[];
  /** A how-to line for each ring (index 0 is ring 1), shown while it is next. */
  courseHints?: string[];
}

/** Checkpoint rings: how close counts as through. */
export const RING = { r: 2.6, dy: 2.0 } as const;
/** Is a player (feet at pos) through the ring centred at c? */
export function inRing(pos: Vec3, c: Vec3): boolean {
  return Math.hypot(pos.x - c.x, pos.z - c.z) < RING.r && Math.abs(pos.y + 1 - c.y) < RING.dy;
}

/** A zipline cable between two points (the cable itself, not the rider's feet). */
export interface Zip { a: Vec3; b: Vec3 }

/** A launch pad on the ground at `at` that throws the player in an arc to `to`. */
export interface Pad {
  at: Vec3;
  to: Vec3;
  /** Trigger radius in meters. */
  r: number;
  /** Launch velocity, worked out from the arc (see padBoost). */
  boost: Vec3;
}

/** Build a pad whose arc peaks `lift` meters above the higher end and lands on `to`. */
export function pad(at: Vec3, to: Vec3, lift = 1.6, r = 0.9): Pad {
  const g = MOVE.gravity;
  const apex = Math.max(at.y, to.y) + lift;
  const vy = Math.sqrt(2 * g * (apex - at.y));
  const t = vy / g + Math.sqrt((2 * (apex - to.y)) / g);
  return { at, to, r, boost: { x: (to.x - at.x) / t, y: vy, z: (to.z - at.z) / t } };
}

export type MapId = "yard" | "terminal" | "ridge" | "outpost" | "downtown" | "scrapyard" | "foundry" | "rooftops" | "highwire" | "depot" | "reactor";

const b = (x: number, z: number, w: number, d: number, h: number, y = 0, kind: Box["kind"] = "cover", color?: number): Box => ({
  min: { x: x - w / 2, y, z: z - d / 2 },
  max: { x: x + w / 2, y: y + h, z: z + d / 2 },
  kind,
  color,
});

/** Mirror a list of boxes through the center so both teams get the same layout. */
function mirrored(list: Box[]): Box[] {
  const out = [...list];
  for (const bx of list) {
    out.push({ ...bx, min: { x: -bx.max.x, y: bx.min.y, z: -bx.max.z }, max: { x: -bx.min.x, y: bx.max.y, z: -bx.min.z } });
  }
  return out;
}

function perimeter(half: number, h: number, color: number): Box[] {
  const t = 1;
  return [
    b(0, -half - t / 2, half * 2 + 2 * t, t, h, 0, "wall", color),
    b(0, half + t / 2, half * 2 + 2 * t, t, h, 0, "wall", color),
    b(-half - t / 2, 0, t, half * 2, h, 0, "wall", color),
    b(half + t / 2, 0, t, half * 2, h, 0, "wall", color),
  ];
}

const C_RED = 0xa8473a, C_BLUE = 0x3a6ea8, C_GREEN = 0x4f7a3a, C_ORANGE = 0xc77b30;
const C_CONCRETE = 0x8d8d86, C_DARK = 0x5f625f, C_WOOD = 0x8a6a45, C_TILE = 0xb9b6ac;

/** Yard: shipping containers, vertical, lots of mantling. Three lanes. */
const yard: GameMap = {
  id: "yard",
  name: "Yard",
  half: 30,
  sky: 0x9fb8cc,
  ground: 0x6f6a5f,
  boxes: [
    ...perimeter(30, 6, C_DARK),
    ...mirrored([
      // left lane containers (stacked)
      b(-18, -12, 2.6, 7, 2.6, 0, "container", C_RED),
      b(-18, -12, 2.6, 7, 2.6, 2.6, "container", C_BLUE),
      b(-12, -18, 7, 2.6, 2.6, 0, "container", C_GREEN),
      // mid cover
      b(-4, -10, 3, 1, 1.1, 0, "cover", C_CONCRETE),
      b(5, -14, 1.2, 1.2, 1.2, 0, "crate", C_WOOD),
      b(6.2, -14, 1.2, 1.2, 1.2, 0, "crate", C_WOOD),
      b(5.6, -14, 1.2, 1.2, 1.2, 1.2, "crate", C_WOOD),
      // right lane
      b(16, -10, 7, 2.6, 2.6, 0, "container", C_ORANGE),
      b(20, -18, 2.6, 7, 2.6, 0, "container", C_GREEN),
      b(13, -20, 1.5, 1.5, 1.5, 0, "crate", C_WOOD),
      // spawn cover
      b(0, -24, 8, 1, 1.2, 0, "cover", C_CONCRETE),
      b(-8, -26, 1.2, 1.2, 1.2, 0, "crate", C_WOOD),
      b(9, -25, 1.2, 1.2, 1.2, 0, "crate", C_WOOD),
      // steps up to the stacked container
      b(-15.6, -8, 2.2, 2.2, 1.3, 0, "crate", C_WOOD),
    ]),
    // center: raised platform with ramps-as-steps
    b(0, 0, 8, 8, 1.6, 0, "platform", C_CONCRETE),
    b(-5, 0, 2, 3, 0.8, 0, "platform", C_CONCRETE),
    b(5, 0, 2, 3, 0.8, 0, "platform", C_CONCRETE),
    b(0, 0, 1, 3, 1.2, 1.6, "cover", C_DARK),
    b(-22, 0, 4, 4, 1.2, 0, "crate", C_WOOD),
    b(22, 0, 4, 4, 1.2, 0, "crate", C_WOOD),
  ],
  pads: [
    // Up onto the stacked containers in each left lane.
    pad({ x: -12, y: 0, z: -12 }, { x: -18, y: 5.2, z: -12 }),
    pad({ x: 12, y: 0, z: 12 }, { x: 18, y: 5.2, z: 12 }),
  ],
  spawns: [
    [{ x: -6, y: 0, z: -27 }, { x: 0, y: 0, z: -27 }, { x: 6, y: 0, z: -27 }, { x: -24, y: 0, z: -24 }, { x: 24, y: 0, z: -24 }, { x: 0, y: 0, z: -20 }],
    [{ x: 6, y: 0, z: 27 }, { x: 0, y: 0, z: 27 }, { x: -6, y: 0, z: 27 }, { x: 24, y: 0, z: 24 }, { x: -24, y: 0, z: 24 }, { x: 0, y: 0, z: 20 }],
  ],
};

/** Terminal: abandoned metro station. Tight corridors, platforms either side of the tracks. */
const terminal: GameMap = {
  id: "terminal",
  name: "Terminal",
  half: 26,
  sky: 0x2b2f36,
  ground: 0x3d3f42,
  boxes: [
    ...perimeter(26, 7, C_DARK),
    // ceiling-height pillars down the middle
    ...[-18, -9, 0, 9, 18].flatMap((x) => [b(x, -3, 1.2, 1.2, 7, 0, "wall", C_TILE), b(x, 3, 1.2, 1.2, 7, 0, "wall", C_TILE)]),
    ...mirrored([
      // raised platform along each side
      b(-6, -17, 40, 10, 1.1, 0, "platform", C_TILE),
      // ticket booths and benches on platform
      b(-14, -17, 3, 2, 2.4, 1.1, "wall", C_BLUE),
      b(4, -18, 4, 0.8, 0.5, 1.1, "crate", C_WOOD),
      b(12, -15, 1, 3, 1.2, 1.1, "cover", C_CONCRETE),
      // corridor walls creating tight rooms at the ends
      b(-20, -9, 0.6, 6, 3.5, 0, "wall", C_TILE),
      b(-14, -22, 0.6, 7, 5.1, 0, "wall", C_TILE),
      b(18, -22, 0.6, 7, 5.1, 0, "wall", C_TILE),
      // a stopped train car on the tracks
      b(-8, -6.5, 14, 2.8, 3, 0, "container", C_ORANGE),
      // track-side cover
      b(10, -8, 2, 1, 1, 0, "crate", C_DARK),
    ]),
    b(-1, 0, 3, 1, 1.1, 0, "cover", C_CONCRETE),
  ],
  // Live third rails between the platforms: jump or slide over them.
  zones: [
    { kind: "shock", min: { x: -25, z: -1.8 }, max: { x: 25, z: -1.3 }, dps: 90 },
    { kind: "shock", min: { x: -25, z: 1.3 }, max: { x: 25, z: 1.8 }, dps: 90 },
  ],
  spawns: [
    [{ x: -22, y: 1.1, z: -16 }, { x: -18, y: 1.1, z: -19 }, { x: -22, y: 1.1, z: -12 }, { x: 20, y: 0, z: -9 }, { x: -23, y: 0, z: -4 }, { x: 0, y: 1.1, z: -20 }],
    [{ x: 22, y: 1.1, z: 16 }, { x: 18, y: 1.1, z: 19 }, { x: 22, y: 1.1, z: 12 }, { x: -20, y: 0, z: 9 }, { x: 23, y: 0, z: 4 }, { x: 0, y: 1.1, z: 20 }],
  ],
};

/** Ridge: hillside village. Long sightlines, terraces to slide down. */
const ridge: GameMap = {
  id: "ridge",
  name: "Ridge",
  half: 34,
  sky: 0xb7d3e8,
  ground: 0x5f7a45,
  boxes: [
    ...perimeter(34, 5, C_DARK),
    ...mirrored([
      // terraces stepping up toward each spawn
      b(0, -28, 68, 12, 1.0, 0, "platform", C_GREEN),
      b(0, -31, 68, 6, 1.0, 1.0, "platform", C_GREEN),
      // houses (enterable via gaps between walls)
      b(-20, -16, 8, 0.5, 3.2, 0, "wall", C_TILE),
      b(-24, -19, 0.5, 6, 3.2, 0, "wall", C_TILE),
      b(-16, -20.5, 0.5, 3, 3.2, 0, "wall", C_TILE),
      b(-20, -19, 8.5, 6.5, 0.3, 3.2, "platform", C_RED),
      b(18, -14, 6, 6, 4.5, 0, "wall", C_TILE),
      b(18, -14, 6.4, 6.4, 0.4, 4.5, "platform", C_RED),
      b(14.2, -12, 1.6, 2, 2.2, 0, "crate", C_WOOD),
      // low stone walls across the long lane
      b(-2, -14, 6, 0.6, 1.0, 0, "cover", C_CONCRETE),
      b(8, -8, 0.6, 5, 1.0, 0, "cover", C_CONCRETE),
      b(-12, -6, 4, 0.6, 1.0, 0, "cover", C_CONCRETE),
      b(28, -6, 2, 2, 1.4, 0, "crate", C_WOOD),
    ]),
    // church tower in the middle: sniper perch reachable by mantling crates
    b(0, 0, 5, 5, 5, 0, "wall", C_TILE),
    b(0, 0, 5.6, 5.6, 0.4, 5, "platform", C_DARK),
    b(-3.6, 1.5, 1.6, 1.6, 1.6, 0, "crate", C_WOOD),
    b(-3.6, -1.2, 1.6, 1.6, 3.5, 0, "crate", C_WOOD),
  ],
  spawns: [
    [{ x: -8, y: 2, z: -31 }, { x: 0, y: 2, z: -31 }, { x: 8, y: 2, z: -31 }, { x: -28, y: 2, z: -31 }, { x: 28, y: 2, z: -31 }, { x: 0, y: 1, z: -24 }],
    [{ x: 8, y: 2, z: 31 }, { x: 0, y: 2, z: 31 }, { x: -8, y: 2, z: 31 }, { x: 28, y: 2, z: 31 }, { x: -28, y: 2, z: 31 }, { x: 0, y: 1, z: 24 }],
  ],
};

/** Build a map from premade models: colliders come from each model's bounds. */
function propMap(base: Omit<GameMap, "boxes" | "props"> & { boxes?: Box[] }, props: Prop[]): GameMap {
  return { ...base, props, boxes: [...(base.boxes ?? []), ...props.flatMap(propColliders)] };
}
const TOON = "Toon Shooter Game Kit by Quaternius (CC0)";

/** Outpost: forward operating base. Containers, sandbag lines and a parked tank. */
const outpost = propMap({
  id: "outpost", name: "Outpost", half: 30, sky: 0xcfd8dc, ground: 0x7a6a50, credit: TOON,
  boxes: perimeter(30, 5, C_DARK),
  pads: [
    // Up onto the water tank by each team's right flank.
    pad({ x: 18, y: 0, z: -19.5 }, { x: 23, y: 4.34, z: -16.6 }),
    pad({ x: -18, y: 0, z: 19.5 }, { x: -23, y: 4.34, z: 16.6 }),
  ],
  zones: [
    { kind: "shock", min: { x: -13.5, z: 5 }, max: { x: -10.5, z: 8 }, dps: 70 },
    { kind: "shock", min: { x: 10.5, z: -8 }, max: { x: 13.5, z: -5 }, dps: 70 },
  ],
  spawns: [
    [{ x: -6, y: 0, z: -27 }, { x: 0, y: 0, z: -27 }, { x: 6, y: 0, z: -27 }, { x: -14, y: 0, z: -27 }, { x: 14, y: 0, z: -27 }, { x: 0, y: 0, z: -19 }],
    [{ x: 6, y: 0, z: 27 }, { x: 0, y: 0, z: 27 }, { x: -6, y: 0, z: 27 }, { x: 14, y: 0, z: 27 }, { x: -14, y: 0, z: 27 }, { x: 0, y: 0, z: 19 }],
  ],
}, [
  ...mirrorProps([
    { id: "props:Container_Long", x: -18, z: -12, rot: 1 },
    { id: "props:Crate", x: -15.9, z: -9 },
    { id: "props:Container_Small", x: -9, z: -20 },
    { id: "props:SackTrench", x: 0, z: -14 },
    { id: "props:SackTrench", x: -7, z: -7 },
    { id: "props:SackTrench_Small", x: 8, z: -8, rot: 1 },
    { id: "props:Barrier_Single", x: 13, z: -16 },
    { id: "props:Barrier_Single", x: -3, z: -22.5 },
    { id: "props:Tank", x: 17, z: -6, rot: 1 },
    { id: "props:WaterTank_Platform", x: 23, z: -17 },
    { id: "props:Crate", x: 5, z: -20 },
    { id: "props:Crate", x: 6.05, z: -20 },
    { id: "props:Crate", x: 5.5, z: -20, y: 0.99 },
    { id: "props:ExplodingBarrel", x: 10, z: -13 },
    { id: "props:ExplodingBarrel", x: 10.9, z: -13.6 },
    { id: "props:Structure_1", x: -24, z: -24 },
    { id: "props:Tree_2", x: 26, z: -26 },
    { id: "props:Tree_1", x: -27, z: -4 },
    { id: "props:Barrier_Large", x: -12, z: -2 },
    { id: "props:Container_Long", x: 21, z: -26 },
    { id: "props:Pipes", x: -24, z: -1 },
    { id: "props:CardboardBoxes_3", x: 5, z: -3 },
    { id: "props:Pallet", x: -2, z: -25 },
  ]),
  { id: "props:WaterTank_Floor", x: 0, z: 0, rot: 1 },
]);

/** Downtown: a city block. Two side streets around a tower, cars for cover. */
const downtown = propMap({
  id: "downtown", name: "Downtown", half: 32, sky: 0xa9c9e6, ground: 0x55585c, credit: "City Builder Bits by Kay Lousberg / KayKit (CC0)",
  boxes: perimeter(32, 6, C_DARK),
  spawns: [
    [{ x: -10, y: 0, z: -28 }, { x: 0, y: 0, z: -28 }, { x: 10, y: 0, z: -28 }, { x: -29, y: 0, z: -28 }, { x: 29, y: 0, z: -28 }, { x: 0, y: 0, z: -22 }],
    [{ x: 10, y: 0, z: 28 }, { x: 0, y: 0, z: 28 }, { x: -10, y: 0, z: 28 }, { x: 29, y: 0, z: 28 }, { x: -29, y: 0, z: 28 }, { x: 0, y: 0, z: 22 }],
  ],
}, [
  ...mirrorProps([
    { id: "city:building_C", x: -21, z: -12, rot: 1 },
    { id: "city:building_A", x: -21, z: -24, rot: 1 },
    { id: "city:building_F", x: 21, z: -12, rot: 3 },
    { id: "city:building_B", x: 21, z: -24, rot: 3 },
    { id: "city:car_taxi", x: -10, z: -10 },
    { id: "city:car_sedan", x: -8, z: -3, rot: 1 },
    { id: "city:car_police", x: 11, z: -9, rot: 1 },
    { id: "city:car_hatchback", x: 9, z: -18 },
    { id: "city:car_stationwagon", x: -29, z: -12 },
    { id: "city:dumpster", x: -14.5, z: -20, rot: 1 },
    { id: "city:dumpster", x: 28.5, z: -5, rot: 1 },
    { id: "city:box_A", x: 3, z: -14 },
    { id: "city:box_B", x: 4, z: -14.8 },
    { id: "city:streetlight", x: -15.5, z: -5, rot: 2 },
    { id: "city:firehydrant", x: 15.5, z: -4 },
    { id: "city:bush", x: -15, z: -27 },
    { id: "city:bush", x: 15, z: -27 },
    { id: "props:ExplodingBarrel", x: -27.5, z: -17 },
    { id: "props:GasTank", x: 14.8, z: -18.5 },
  ]),
  { id: "city:building_H", x: 0, z: 0 },
]);

/** Scrapyard: wrecked cars and junk piles. Short sightlines, lots of flanks. */
const scrapyard = propMap({
  id: "scrapyard", name: "Scrapyard", half: 28, sky: 0xd9c7a7, ground: 0x6b5f4b, credit: TOON,
  boxes: perimeter(28, 5, C_DARK),
  pads: [
    // Up onto the stacked containers in each corner.
    pad({ x: 16, y: 0, z: -19 }, { x: 22, y: 5.42, z: -22 }),
    pad({ x: -16, y: 0, z: 19 }, { x: -22, y: 5.42, z: 22 }),
  ],
  zips: [
    // Corner stack to corner stack, right over the burning wreck in the middle.
    { a: { x: 21.5, y: 7.4, z: -21.5 }, b: { x: -21.5, y: 7.4, z: 21.5 } },
  ],
  zones: [{ kind: "fire", min: { x: -1.4, z: -1.4 }, max: { x: 1.4, z: 1.4 }, dps: 60 }],
  spawns: [
    [{ x: -6, y: 0, z: -25 }, { x: 0, y: 0, z: -25 }, { x: 6, y: 0, z: -25 }, { x: -16, y: 0, z: -25 }, { x: 16, y: 0, z: -25 }, { x: 0, y: 0, z: -23 }],
    [{ x: 6, y: 0, z: 25 }, { x: 0, y: 0, z: 25 }, { x: -6, y: 0, z: 25 }, { x: 16, y: 0, z: 25 }, { x: -16, y: 0, z: 25 }, { x: 0, y: 0, z: 23 }],
  ],
}, [
  ...mirrorProps([
    { id: "props:Debris_BrokenCar", x: -14, z: -10, rot: 1 },
    { id: "props:Debris_BrokenCar", x: 6, z: -15 },
    { id: "props:Debris_BrokenCar", x: 16, z: -4, rot: 1 },
    { id: "props:Debris_Tires", x: -4, z: -12 },
    { id: "props:Debris_Tires", x: 20, z: -15 },
    { id: "props:TrashContainer", x: -20, z: -19, rot: 1 },
    { id: "props:TrashContainer", x: 3, z: -6 },
    { id: "props:Container_Small", x: 22, z: -22 },
    { id: "props:Container_Small", x: 22, z: -22, y: 2.71 },
    { id: "props:Pipes", x: -8, z: -19, rot: 1 },
    { id: "props:CardboardBoxes_3", x: 11, z: -11 },
    { id: "props:CardboardBoxes_2", x: 12.4, z: -11 },
    { id: "props:GasTank", x: -21, z: -8 },
    { id: "props:ExplodingBarrel", x: -19.8, z: -7 },
    { id: "props:MetalFence", x: -6, z: -4 },
    { id: "props:Barrier_Trash", x: 0, z: -15.5 },
    { id: "props:Tree_3", x: -24, z: -25 },
    { id: "props:Tree_4", x: 24, z: -2 },
    { id: "props:Pallet", x: -1, z: -9 },
    { id: "props:Pallet_Broken", x: 9, z: -22 },
    { id: "props:SackTrench_Small", x: 7, z: -3.5 },
  ]),
]);

const C_RUST = 0x7a4a32, C_STEEL = 0x6c7680, C_HOT = 0x3a2a24;

/** Foundry: a steel mill at dusk. Catwalks over three lanes, furnaces with molten spill, a conveyor through mid. */
const foundry: GameMap = {
  id: "foundry", name: "Foundry", half: 26, sky: 0x3b2e2a, ground: 0x5a544f,
  boxes: [
    ...perimeter(26, 7, C_HOT),
    ...mirrored([
      // Lane walls with doorways.
      b(-9, -15, 1, 6, 3.2, 0, "wall", C_STEEL),
      b(-9, -5, 1, 6, 3.2, 0, "wall", C_STEEL),
      b(9, -15, 1, 6, 3.2, 0, "wall", C_STEEL),
      b(9, -5, 1, 6, 3.2, 0, "wall", C_STEEL),
      // Left catwalk with crate steps up to it.
      b(-19, -9, 4, 12, 0.3, 2.4, "platform", C_STEEL),
      b(-19, -18.2, 2.2, 2.2, 1.2, 0, "crate", C_WOOD),
      b(-19, -16.2, 2.2, 1.8, 2.7, 0, "crate", C_WOOD),
      b(-17.4, -9, 0.2, 6, 1.1, 2.7, "cover", C_RUST),
      // Furnace on the right, with ingot crates in front.
      b(17.5, -9, 6, 6, 5, 0, "wall", C_HOT),
      b(13.2, -13.5, 1.4, 1.4, 1.2, 0, "crate", C_RUST),
      b(13.2, -4.5, 1.4, 1.4, 1.2, 0, "crate", C_RUST),
      // Mid lane cover.
      b(0, -10, 4, 1, 1.15, 0, "cover", C_CONCRETE),
      b(-4.5, -15, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(4, -6, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(4, -6, 1.3, 1.3, 1.3, 1.3, "crate", C_WOOD),
      // Support pillars.
      b(-6, -3, 1, 1, 7, 0, "wall", C_STEEL),
      // Spawn cover.
      b(0, -20.5, 7, 1, 1.2, 0, "cover", C_CONCRETE),
      b(-14, -22, 1.4, 1.4, 1.4, 0, "crate", C_WOOD),
      b(14, -22, 3, 1.2, 1.1, 0, "cover", C_STEEL),
    ]),
    // Conveyor through mid: low enough to vault, with a hopper in the middle.
    b(-6, 0, 8, 1.6, 0.9, 0, "platform", C_RUST),
    b(6, 0, 8, 1.6, 0.9, 0, "platform", C_RUST),
    b(0, 0, 2.4, 2.4, 2.6, 0, "container", C_STEEL),
  ],
  pads: [
    // Over the fire and up onto each furnace roof.
    pad({ x: 11, y: 0, z: -9 }, { x: 18, y: 5, z: -9 }),
    pad({ x: -11, y: 0, z: 9 }, { x: -18, y: 5, z: 9 }),
  ],
  zones: [
    { kind: "fire", min: { x: 14, z: -10.5 }, max: { x: 14.6, z: -7.5 }, dps: 60 },
    { kind: "fire", min: { x: -14.6, z: 7.5 }, max: { x: -14, z: 10.5 }, dps: 60 },
  ],
  spawns: [
    [{ x: -5, y: 0, z: -23.5 }, { x: 0, y: 0, z: -23.5 }, { x: 5, y: 0, z: -23.5 }, { x: -20, y: 0, z: -23 }, { x: 20, y: 0, z: -23 }, { x: 0, y: 0, z: -18 }],
    [{ x: 5, y: 0, z: 23.5 }, { x: 0, y: 0, z: 23.5 }, { x: -5, y: 0, z: 23.5 }, { x: 20, y: 0, z: 23 }, { x: -20, y: 0, z: 23 }, { x: 0, y: 0, z: 18 }],
  ],
};

const C_BRICK = 0x8a4b3c, C_BRICK2 = 0x6d5a4e, C_ROOF = 0x4a4d52, C_AC = 0x9aa1a8;

/** Rooftops: two levels. Alleys on the ground, flat roofs above joined by planks; AC units and crates are the stairs. */
const rooftops = propMap({
  id: "rooftops", name: "Rooftops", half: 28, sky: 0x8fa7c4, ground: 0x4c4a48, credit: TOON,
  boxes: [
    ...perimeter(28, 10, C_DARK),
    ...mirrored([
      // Corner blocks (roof at 5 m) and the small block in front of each spawn (roof at 5 m).
      b(-17, -12, 12, 10, 5, 0, "wall", C_BRICK),
      b(17, -12, 12, 10, 5, 0, "wall", C_BRICK2),
      b(0, -12, 5, 6, 4, 0, "wall", C_BRICK2),
      // Low side blocks by mid (roof at 4 m).
      b(-21, 0, 8, 4, 4, 0, "wall", C_BRICK),
      // Planks between roofs.
      b(-6.75, -12, 8.5, 1.6, 0.3, 4.7, "platform", C_WOOD),
      b(0, -5.6, 1.6, 6.8, 0.3, 3.7, "platform", C_WOOD),
      b(-20, -4.5, 1.6, 5, 0.3, 4.7, "platform", C_WOOD),
      // Stairs up: AC units and crates in two steps, then mantle onto the roof.
      b(-19, -17.6, 1.6, 1.2, 3.2, 0, "cover", C_AC),
      b(-17.4, -17.6, 1.6, 1.2, 1.6, 0, "crate", C_WOOD),
      b(-10.4, -9, 1.2, 1.6, 3.2, 0, "cover", C_AC),
      b(-10.4, -10.6, 1.2, 1.6, 1.6, 0, "crate", C_WOOD),
      b(19, -17.6, 1.6, 1.2, 3.2, 0, "cover", C_AC),
      b(17.4, -17.6, 1.6, 1.2, 1.6, 0, "crate", C_WOOD),
      b(-5.6, -2.2, 1.2, 1.4, 1.6, 0, "crate", C_WOOD),
      b(-5.6, -0.8, 1.2, 1.4, 3.2, 0, "cover", C_AC),
      b(-5.6, 0.6, 1.2, 1.4, 4.6, 0, "cover", C_AC),
      // Roof cover: parapets facing mid and AC units.
      b(-17, -7.4, 7, 0.4, 1.1, 5, "cover", C_ROOF),
      b(17, -7.4, 4, 0.4, 1.1, 5, "cover", C_ROOF),
      b(13, -14, 1.6, 1.6, 1.3, 5, "cover", C_AC),
      b(-1.2, -13.6, 1.6, 1.4, 1.3, 4, "cover", C_AC),
      b(0, -2.7, 4, 0.4, 1.1, 6, "cover", C_ROOF),
      // Alley cover on the ground.
      b(-7.5, -20, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(7.5, -6, 3, 1, 1.15, 0, "cover", C_CONCRETE),
      b(-13, -3.5, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(11, -3, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(11, -3, 1.3, 1.3, 1.3, 1.3, "crate", C_WOOD),
      // Spawn cover.
      b(0, -22, 6, 1, 1.2, 0, "cover", C_CONCRETE),
    ]),
    // The tall block in the middle (roof at 6 m).
    b(0, 0, 10, 4.4, 6, 0, "wall", C_BRICK),
  ],
  pads: [
    // From the alleys beside each spawn up onto the corner roofs.
    pad({ x: -6, y: 0, z: -17 }, { x: -14, y: 5, z: -14 }),
    pad({ x: 6, y: 0, z: -17 }, { x: 16, y: 5, z: -16 }),
    pad({ x: 6, y: 0, z: 17 }, { x: 14, y: 5, z: 14 }),
    pad({ x: -6, y: 0, z: 17 }, { x: -16, y: 5, z: 16 }),
  ],
  zips: [
    // Down each side, corner roof to corner roof, over the low blocks.
    { a: { x: -15, y: 8.1, z: -11 }, b: { x: -15, y: 8.1, z: 11 } },
    { a: { x: 15, y: 8.1, z: -11 }, b: { x: 15, y: 8.1, z: 11 } },
  ],
  // Pad up, zip down the left side, climb the middle block, pad up the far corner, zip back down the right.
  course: [
    { x: 0, y: 0, z: -25 },
    { x: -6, y: 3.2, z: -17 },
    { x: -14, y: 6.2, z: -13 },
    { x: -15, y: 7.15, z: 0 },
    { x: -15, y: 6.2, z: 13 },
    { x: 0, y: 7.2, z: 0 },
    { x: 6, y: 3.2, z: 17 },
    { x: 14, y: 6.2, z: 14 },
    { x: 15, y: 7.15, z: 0 },
    { x: 15, y: 6.2, z: -13 },
  ],
  courseHints: [
    "Run onto the green launch pad.",
    "The pad throws you onto the roof. Just land: you can't steer mid-arc.",
    "Jump into the cable to ride the zipline.",
    "Ride to the end of the line, or jump to let go early.",
    "Climb the crates and AC units: jump into a ledge to mantle up.",
    "Sprint (Shift), then crouch (C) to slide. Jump out of a slide to keep your speed.",
    "Double-tap sprint for a faster tactical sprint.",
    "Jump into the cable again.",
    "Last ring! Press R any time to restart and beat your time.",
  ],
  zones: [
    // Live wires spilling from a broken AC unit on each side roof.
    { kind: "shock", min: { x: -23, z: -1 }, max: { x: -21.4, z: 1 }, dps: 60, y: 4 },
    { kind: "shock", min: { x: 21.4, z: -1 }, max: { x: 23, z: 1 }, dps: 60, y: 4 },
  ],
  spawns: [
    [{ x: -6, y: 0, z: -25 }, { x: 0, y: 0, z: -25 }, { x: 6, y: 0, z: -25 }, { x: -14, y: 0, z: -25 }, { x: 14, y: 0, z: -25 }, { x: -9, y: 0, z: -22 }],
    [{ x: 6, y: 0, z: 25 }, { x: 0, y: 0, z: 25 }, { x: -6, y: 0, z: 25 }, { x: 14, y: 0, z: 25 }, { x: -14, y: 0, z: 25 }, { x: 9, y: 0, z: 22 }],
  ],
}, [
  ...mirrorProps([
    { id: "props:TrashContainer", x: -7.5, z: -9, rot: 1 },
    { id: "props:CardboardBoxes_3", x: 8.5, z: -19 },
    { id: "props:StreetLight", x: -25, z: -20 },
    { id: "props:WaterTank_Floor", x: 20, z: -11, y: 5 },
    { id: "props:Pallet", x: -14, z: -19.5 },
    { id: "props:ExplodingBarrel", x: 25.5, z: -4 },
  ]),
]);

/** Highwire: four towers, launch pads up and two ziplines that cross over mid from each tower to the far one. */
const C_TOWER = 0x7d8794, C_TOWER2 = 0x5c6672, C_TEAL = 0x2f7f86;
const highwire = propMap({
  id: "highwire", name: "Highwire", half: 30, sky: 0xa7c3dd, ground: 0x6b6f72, credit: TOON,
  boxes: [
    ...perimeter(30, 9, C_DARK),
    ...mirrored([
      // Towers (roof at 7 m) with a parapet facing mid.
      b(-18, -14, 8, 8, 7, 0, "wall", C_TOWER),
      b(18, -14, 8, 8, 7, 0, "wall", C_TOWER2),
      b(-18, -10.2, 8, 0.4, 1.1, 7, "cover", C_DARK),
      b(18, -10.2, 8, 0.4, 1.1, 7, "cover", C_DARK),
      b(-20.5, -16, 1.4, 1.4, 1.2, 7, "crate", C_WOOD),
      // Lane walls and cover on the ground.
      b(-8, -7, 1, 6, 3, 0, "wall", C_TEAL),
      b(8, -7, 1, 6, 3, 0, "wall", C_TEAL),
      b(-3, -12, 3, 1, 1.15, 0, "cover", C_CONCRETE),
      b(3.5, -16, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(-24, -3, 4, 1, 1.2, 0, "cover", C_CONCRETE),
      b(24, -4, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(24, -4, 1.3, 1.3, 1.3, 1.3, "crate", C_WOOD),
      // Spawn cover.
      b(0, -24, 8, 1, 1.2, 0, "cover", C_CONCRETE),
    ]),
    // Mid: a container with crates to climb, under the crossing cables.
    b(0, 0, 2.6, 6, 2.6, 0, "container", C_ORANGE),
    b(-2.1, 2, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
    b(2.1, -2, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
  ],
  pads: [
    pad({ x: -10, y: 0, z: -19 }, { x: -17, y: 7, z: -15 }),
    pad({ x: 10, y: 0, z: -19 }, { x: 17, y: 7, z: -15 }),
    pad({ x: 10, y: 0, z: 19 }, { x: 17, y: 7, z: 15 }),
    pad({ x: -10, y: 0, z: 19 }, { x: -17, y: 7, z: 15 }),
  ],
  zips: [
    { a: { x: -16, y: 10.1, z: -12 }, b: { x: 16, y: 10.1, z: 12 } },
    { a: { x: 16, y: 10.1, z: -12 }, b: { x: -16, y: 10.1, z: 12 } },
  ],
  // Pad up, zip across, down to the container, pad up the other side, zip back.
  course: [
    { x: 0, y: 0, z: -27 },
    { x: -10, y: 3.2, z: -19 },
    { x: -17, y: 8.2, z: -14 },
    { x: 0, y: 9.1, z: 0 },
    { x: 17, y: 8.2, z: 14 },
    { x: 0, y: 3.7, z: 0 },
    { x: 10, y: 3.2, z: -19 },
    { x: 17, y: 8.2, z: -14 },
    { x: -6.4, y: 9.1, z: 4.8 },
    { x: -17, y: 8.2, z: 14 },
  ],
  courseHints: [
    "Run onto the green launch pad.",
    "Land on the tower roof.",
    "Jump into the cable at the roof's edge to ride the zipline.",
    "Drop onto the far tower when the line ends.",
    "Climb the crates onto the container: jump into a ledge to mantle.",
    "Back down and onto the other launch pad.",
    "Land on the tower.",
    "Jump into the second cable.",
    "Last ring! Press R any time to restart.",
  ],
  spawns: [
    [{ x: -6, y: 0, z: -27 }, { x: 0, y: 0, z: -27 }, { x: 6, y: 0, z: -27 }, { x: -14, y: 0, z: -26 }, { x: 14, y: 0, z: -26 }, { x: 0, y: 0, z: -21 }],
    [{ x: 6, y: 0, z: 27 }, { x: 0, y: 0, z: 27 }, { x: -6, y: 0, z: 27 }, { x: 14, y: 0, z: 26 }, { x: -14, y: 0, z: 26 }, { x: 0, y: 0, z: 21 }],
  ],
}, [
  ...mirrorProps([
    { id: "props:StreetLight", x: -12, z: -26.5 },
    { id: "props:StreetLight", x: 12, z: -26.5 },
    { id: "props:Tree_1", x: -26, z: -24 },
    { id: "props:Tree_3", x: 26.5, z: -19 },
    { id: "props:ExplodingBarrel", x: -5, z: -9 },
    { id: "props:ExplodingBarrel", x: 13, z: -7.5 },
    { id: "props:Pallet", x: 6, z: -21 },
    { id: "props:TrashContainer", x: 27, z: -11, rot: 1 },
    { id: "props:WaterTank_Floor", x: -21, z: -12.5, y: 7 },
    { id: "props:CardboardBoxes_3", x: -26, z: -9 },
  ]),
]);

/** Depot: a rail yard. Two parked trains split the middle, a footbridge crosses over them, and a zipline runs corner to corner. */
const C_TRAIN = [0x3a6ea8, 0xa8473a, 0x4f7a3a, 0xc77b30] as const;
const depot = propMap({
  id: "depot", name: "Depot", half: 28, sky: 0xd8c7ad, ground: 0x6a645a, credit: TOON,
  boxes: [
    ...perimeter(28, 7, C_DARK),
    ...mirrored([
      // Train cars on the near track, with gaps to slip through.
      b(-16.5, -3.5, 9, 2.8, 3.2, 0, "container", C_TRAIN[0]),
      b(-5.5, -3.5, 9, 2.8, 3.2, 0, "container", C_TRAIN[1]),
      b(5.5, -3.5, 9, 2.8, 3.2, 0, "container", C_TRAIN[2]),
      b(16.5, -3.5, 9, 2.8, 3.2, 0, "container", C_TRAIN[3]),
      // Crate steps onto a car roof.
      b(-8, -5.7, 1.6, 1.6, 1.6, 0, "crate", C_WOOD),
      // Station platform beside the track.
      b(-12, -8, 12, 2.2, 0.9, 0, "platform", C_TILE),
      // Footbridge stair tower and its crate step.
      b(0, -10.5, 3, 3, 3.2, 0, "wall", C_STEEL),
      b(-2.3, -10.5, 1.6, 3, 1.6, 0, "crate", C_WOOD),
      // Signal tower (roof 5 m) and a low shed (roof 2.4 m) with a step.
      b(-21, -13, 5, 5, 5, 0, "wall", C_STEEL),
      b(-21, -10.4, 5, 0.3, 1, 5, "cover", C_DARK),
      b(21, -13, 5, 5, 2.4, 0, "wall", C_BRICK2),
      b(17.9, -12, 1.2, 1.2, 1.2, 0, "crate", C_WOOD),
      // Ground cover.
      b(-12, -17, 1, 5, 2.2, 0, "wall", C_CONCRETE),
      b(9, -15, 1.3, 1.3, 1.3, 0, "crate", C_WOOD),
      b(9, -15, 1.3, 1.3, 1.3, 1.3, "crate", C_WOOD),
      b(-4, -15, 3, 1, 1.15, 0, "cover", C_CONCRETE),
      b(14, -7.8, 3, 1, 1.15, 0, "cover", C_CONCRETE),
      // Spawn cover.
      b(0, -22, 6, 1, 1.2, 0, "cover", C_CONCRETE),
    ]),
    // The footbridge over both tracks.
    b(0, 0, 3, 18, 0.3, 4.5, "platform", C_STEEL),
  ],
  pads: [
    // Up onto each signal tower.
    pad({ x: -14, y: 0, z: -19 }, { x: -20, y: 5, z: -14 }),
    pad({ x: 14, y: 0, z: 19 }, { x: 20, y: 5, z: 14 }),
  ],
  zips: [
    // Signal tower to signal tower, high over the footbridge.
    { a: { x: -20, y: 8.1, z: -12 }, b: { x: 20, y: 8.1, z: 12 } },
  ],
  // Pad up, zip over the bridge, climb onto the bridge, hop onto a train, finish on the platform.
  course: [
    { x: 0, y: 0, z: -25 },
    { x: -14, y: 3.2, z: -19 },
    { x: -20, y: 6.2, z: -13.5 },
    { x: 0, y: 7.15, z: 0 },
    { x: 20, y: 6.2, z: 13.5 },
    { x: 0, y: 6.0, z: 6 },
    { x: 5.5, y: 4.4, z: 3.5 },
    { x: -12, y: 2.1, z: -8 },
  ],
  courseHints: [
    "Run onto the green launch pad.",
    "Land on the signal tower.",
    "Jump into the cable to ride over the footbridge.",
    "Drop onto the far signal tower.",
    "Climb the crate and stair tower onto the footbridge.",
    "Hop down onto the train roof.",
    "Finish on the station platform. Press R to run it again.",
  ],
  spawns: [
    [{ x: -6, y: 0, z: -25 }, { x: 0, y: 0, z: -25 }, { x: 6, y: 0, z: -25 }, { x: -14, y: 0, z: -25 }, { x: 14, y: 0, z: -25 }, { x: -9, y: 0, z: -22 }],
    [{ x: 6, y: 0, z: 25 }, { x: 0, y: 0, z: 25 }, { x: -6, y: 0, z: 25 }, { x: 14, y: 0, z: 25 }, { x: -14, y: 0, z: 25 }, { x: 9, y: 0, z: 22 }],
  ],
}, [
  ...mirrorProps([
    { id: "props:StreetLight", x: -25, z: -21 },
    { id: "props:StreetLight", x: 6, z: -9.6 },
    { id: "props:ExplodingBarrel", x: -14, z: -11 },
    { id: "props:ExplodingBarrel", x: 12.5, z: -10 },
    { id: "props:TrafficCone", x: -1.5, z: -7 },
    { id: "props:Pallet", x: 4, z: -19 },
    { id: "props:Debris_Tires", x: 24, z: -24 },
  ]),
]);

/** Reactor: a sealed core in the middle under a ring catwalk. Pads throw you onto the core, ziplines cross over it. */
const C_CORE = 0x2f7f86, C_PIPE = 0x8a5a3c;
const reactor = propMap({
  id: "reactor", name: "Reactor", half: 28, sky: 0x1c2733, ground: 0x4d5357, credit: TOON,
  boxes: [
    ...perimeter(28, 7, C_DARK),
    // The core (roof 3.5 m) with a cap to hide behind on top.
    b(0, 0, 6, 6, 3.5, 0, "wall", C_STEEL),
    b(0, 0, 2, 2, 1.1, 3.5, "cover", C_CORE),
    ...mirrored([
      // Ring catwalk at 4.3 m: the south run, the west run (mirrored into north and east).
      b(0, -9, 20, 2.2, 0.3, 4, "platform", C_STEEL),
      b(-9, 0, 2.2, 15.8, 0.3, 4, "platform", C_STEEL),
      // Low rails along the outer edge of the catwalk.
      b(-4, -9.95, 4, 0.3, 1, 4.3, "cover", C_DARK),
      b(-9.95, 3, 0.3, 4, 1, 4.3, "cover", C_DARK),
      // Corner guards: zipline riders hit these and drop onto the catwalk.
      b(-9.4, -9.95, 1.5, 0.3, 1.4, 4.3, "cover", C_DARK),
      b(-9.95, -9.25, 0.3, 1.4, 1.4, 4.3, "cover", C_DARK),
      b(9.4, -9.95, 1.5, 0.3, 1.4, 4.3, "cover", C_DARK),
      b(9.95, -9.25, 0.3, 1.4, 1.4, 4.3, "cover", C_DARK),
      // Pillars under the catwalk corners.
      b(-9, -9, 0.8, 0.8, 4, 0, "wall", C_DARK),
      b(9, -9, 0.8, 0.8, 4, 0, "wall", C_DARK),
      // Way up: crate, then a steel step, then onto the catwalk.
      b(5.5, -12.5, 1.6, 1.6, 1.5, 0, "crate", C_WOOD),
      b(5.5, -10.8, 1.6, 1.4, 2.9, 0, "wall", C_STEEL),
      // Cooling tower (no way up) and a pump house with a step onto its roof.
      b(-20, -19, 7, 7, 9, 0, "wall", C_CONCRETE),
      b(20, -19, 6, 5, 2.6, 0, "wall", C_BRICK2),
      b(16.5, -19, 1.2, 1.2, 1.2, 0, "crate", C_WOOD),
      // Pipe runs and ground cover.
      b(-14, -5, 6, 1, 1.1, 0, "cover", C_PIPE),
      b(14, -2, 1, 6, 1.1, 0, "cover", C_PIPE),
      b(-17, 4, 1, 6, 2.2, 0, "wall", C_CONCRETE),
      b(-15, -12, 1.4, 1.4, 1.4, 0, "crate", C_WOOD),
      b(11, -16, 1, 4, 2.2, 0, "wall", C_CONCRETE),
      b(-5, -15, 3, 1, 1.15, 0, "cover", C_CONCRETE),
      // Spawn cover.
      b(0, -21, 6, 1, 1.2, 0, "cover", C_CONCRETE),
    ]),
  ],
  zones: [
    // Live conduits along the core's flanks.
    { kind: "shock", min: { x: 3, z: -1.5 }, max: { x: 4.4, z: 1.5 }, dps: 45 },
    { kind: "shock", min: { x: -4.4, z: -1.5 }, max: { x: -3, z: 1.5 }, dps: 45 },
  ],
  pads: [
    // Onto the core from each side.
    pad({ x: 0, y: 0, z: -6.4 }, { x: 0, y: 3.5, z: -2 }),
    pad({ x: 0, y: 0, z: 6.4 }, { x: 0, y: 3.5, z: 2 }),
  ],
  zips: [
    // Catwalk corner to catwalk corner, crossing over the core.
    { a: { x: -9, y: 7.15, z: -9 }, b: { x: 9, y: 7.15, z: 9 } },
    { a: { x: 9, y: 7.15, z: -9 }, b: { x: -9, y: 7.15, z: 9 } },
  ],
  // Climb to the catwalk, zip over the core, then take the pad up onto it.
  course: [
    { x: 0, y: 0, z: -25 },
    { x: 5.5, y: 2.5, z: -12.5 },
    { x: 5.5, y: 6, z: -9.2 },
    { x: -9, y: 5.3, z: -9 },
    { x: 0, y: 6.2, z: 0 },
    { x: 9, y: 5.3, z: 9 },
    { x: 0, y: 1, z: 5.6 },
    { x: 0, y: 4.5, z: 1.8 },
  ],
  courseHints: [
    "Run to the crate by the catwalk and jump onto it.",
    "Climb the steel step onto the catwalk.",
    "Follow the catwalk to the corner.",
    "Jump into the cable to ride over the core.",
    "Let the corner guard stop you on the far catwalk.",
    "Drop down and run onto the green launch pad.",
    "Land on the core roof to finish. Press R to run it again.",
  ],
  spawns: [
    [{ x: -6, y: 0, z: -25 }, { x: 0, y: 0, z: -25 }, { x: 6, y: 0, z: -25 }, { x: -12, y: 0, z: -25 }, { x: 12, y: 0, z: -25 }, { x: -9, y: 0, z: -22 }],
    [{ x: 6, y: 0, z: 25 }, { x: 0, y: 0, z: 25 }, { x: -6, y: 0, z: 25 }, { x: 12, y: 0, z: 25 }, { x: -12, y: 0, z: 25 }, { x: 9, y: 0, z: 22 }],
  ],
}, [
  ...mirrorProps([
    { id: "props:StreetLight", x: -25, z: -12 },
    { id: "props:ExplodingBarrel", x: -12, z: -14 },
    { id: "props:ExplodingBarrel", x: 15, z: -8 },
    { id: "props:TrafficCone", x: 2.5, z: -13 },
    { id: "props:Pallet", x: 6, z: -19 },
    { id: "props:Debris_Tires", x: 24, z: -25 },
  ]),
]);

export const MAPS: Record<MapId, GameMap> = { yard, terminal, ridge, outpost, downtown, scrapyard, foundry, rooftops, highwire, depot, reactor };
export const MAP_IDS = Object.keys(MAPS) as MapId[];
