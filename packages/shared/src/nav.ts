import type { GameMap } from "./map.ts";

/**
 * A coarse walk grid for bots: 1 m cells over the play area, blocked where a wall or
 * crate taller than a mantle stands on the ground floor, and in hazard-free terms only.
 * Built once per map and cached.
 */
const CELL = 1;
/** Tops at or below this are stepped or mantled over, so they do not block. */
const STEP = 1.2;
/** Boxes starting above this are overhead (catwalks, roofs) and do not block the floor. */
const OVERHEAD = 1.9;
/** Clearance kept from walls, a little over the player radius. */
const PAD = 0.45;

interface Grid { n: number; half: number; blocked: Uint8Array }
const grids = new Map<string, Grid>();

function grid(map: GameMap): Grid {
  let g = grids.get(map.id);
  if (g) return g;
  const n = Math.ceil((map.half * 2) / CELL);
  const blocked = new Uint8Array(n * n);
  for (const b of map.boxes) {
    if (b.max.y <= STEP || b.min.y >= OVERHEAD) continue;
    const x0 = Math.max(0, Math.floor((b.min.x - PAD + map.half) / CELL)), x1 = Math.min(n - 1, Math.floor((b.max.x + PAD + map.half) / CELL));
    const z0 = Math.max(0, Math.floor((b.min.z - PAD + map.half) / CELL)), z1 = Math.min(n - 1, Math.floor((b.max.z + PAD + map.half) / CELL));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) blocked[z * n + x] = 1;
  }
  g = { n, half: map.half, blocked };
  grids.set(map.id, g);
  return g;
}

const cellOf = (g: Grid, v: number) => Math.max(0, Math.min(g.n - 1, Math.floor((v + g.half) / CELL)));
const centre = (g: Grid, c: number) => (c + 0.5) * CELL - g.half;

/** Nearest open cell to (cx, cz), searching outward a few rings. */
function open(g: Grid, cx: number, cz: number): number {
  if (!g.blocked[cz * g.n + cx]) return cz * g.n + cx;
  for (let r = 1; r < 6; r++)
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, z = cz + dz;
      if (x >= 0 && z >= 0 && x < g.n && z < g.n && !g.blocked[z * g.n + x]) return z * g.n + x;
    }
  return cz * g.n + cx;
}

/** True when the straight cell line from a to b crosses no blocked cell. */
function sight(g: Grid, a: number, b: number): boolean {
  const ax = a % g.n, az = Math.floor(a / g.n), bx = b % g.n, bz = Math.floor(b / g.n);
  const steps = Math.max(Math.abs(bx - ax), Math.abs(bz - az)) * 2;
  for (let i = 1; i < steps; i++) {
    const x = Math.round(ax + ((bx - ax) * i) / steps), z = Math.round(az + ((bz - az) * i) / steps);
    if (g.blocked[z * g.n + x]) return false;
  }
  return true;
}

/**
 * Ground-floor waypoints from one spot to another, start excluded, goal included.
 * Falls back to the goal alone when there is no route on the grid (it may be up a pad or a zip).
 */
export function navPath(map: GameMap, from: { x: number; z: number }, to: { x: number; z: number }): Array<{ x: number; z: number }> {
  const g = grid(map);
  const s = open(g, cellOf(g, from.x), cellOf(g, from.z)), t = open(g, cellOf(g, to.x), cellOf(g, to.z));
  if (s === t || sight(g, s, t)) return [{ x: to.x, z: to.z }];
  const N = g.n * g.n;
  const cost = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const tx = t % g.n, tz = Math.floor(t / g.n);
  const h = (c: number) => Math.hypot((c % g.n) - tx, Math.floor(c / g.n) - tz);
  // A small binary heap of [f, cell].
  const heap: Array<[number, number]> = [[h(s), s]];
  const push = (e: [number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= e[0]) break; heap[i] = heap[p]!; i = p; } heap[i] = e; };
  const pop = () => { const top = heap[0]!, last = heap.pop()!; if (heap.length) { let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; const fm = () => (m === i ? last[0] : heap[m]![0]); if (l < heap.length && heap[l]![0] < fm()) m = l; if (r < heap.length && heap[r]![0] < fm()) m = r; if (m === i) break; heap[i] = heap[m]!; i = m; } heap[i] = last; } return top; };
  cost[s] = 0;
  let found = false;
  while (heap.length) {
    const [, c] = pop();
    if (done[c]) continue;
    done[c] = 1;
    if (c === t) { found = true; break; }
    const cx = c % g.n, cz = Math.floor(c / g.n);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const x = cx + dx, z = cz + dz;
      if (x < 0 || z < 0 || x >= g.n || z >= g.n) continue;
      const k = z * g.n + x;
      if (g.blocked[k] || done[k]) continue;
      // No corner cutting past a blocked cell.
      if (dx && dz && (g.blocked[cz * g.n + x] || g.blocked[z * g.n + cx])) continue;
      const nc = cost[c]! + (dx && dz ? Math.SQRT2 : 1);
      if (nc < cost[k]!) { cost[k] = nc; prev[k] = c; push([nc + h(k), k]); }
    }
  }
  if (!found) return [{ x: to.x, z: to.z }];
  const cells: number[] = [];
  for (let c = t; c !== -1; c = prev[c]!) cells.push(c);
  cells.reverse();
  // String-pull: keep only the cells where the straight line breaks.
  const out: Array<{ x: number; z: number }> = [];
  let anchor = cells[0]!;
  for (let i = 1; i < cells.length - 1; i++) {
    if (!sight(g, anchor, cells[i + 1]!)) { anchor = cells[i]!; out.push({ x: centre(g, anchor % g.n), z: centre(g, Math.floor(anchor / g.n)) }); }
  }
  out.push({ x: to.x, z: to.z });
  return out;
}
