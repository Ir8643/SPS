import type { Vec3 } from "./math.ts";

export interface Box {
  min: Vec3;
  max: Vec3;
  /** Visual material hint for the client. */
  kind?: "wall" | "cover" | "crate" | "container" | "platform" | "floor";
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
}

export type MapId = "yard" | "terminal" | "ridge";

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

export const MAPS: Record<MapId, GameMap> = { yard, terminal, ridge };
export const MAP_IDS = Object.keys(MAPS) as MapId[];
