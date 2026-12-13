import * as THREE from "three";
import { inRing, RING, type MapId, type Vec3 } from "@sps/shared";

const KEY = "sps.parkour";
/** Personal bests per map, in ms. */
export function bestTime(map: MapId): number | null {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>)[map] ?? null; } catch { return null; }
}
function saveBest(map: MapId, ms: number) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
    all[map] = ms;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* storage full or blocked */ }
}

export const fmtTime = (ms: number) => {
  const s = ms / 1000, m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}`;
};

const C_NEXT = new THREE.Color(0xfacc15), C_LATER = new THREE.Color(0x38bdf8), C_FINISH = new THREE.Color(0x4ade80);

/** Parkour run: checkpoint rings (one instanced draw), the clock and personal bests. Runs on the predicted position. */
export class Course {
  readonly root = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private base: THREE.Matrix4[] = [];
  next = 1;
  private startAt = -1;
  /** Finished run time in ms, until the next restart. */
  finished: number | null = null;
  private t = 0;

  constructor(private readonly map: MapId, private readonly points: Vec3[]) {
    const rings = points.length - 1;
    this.mesh = new THREE.InstancedMesh(new THREE.TorusGeometry(RING.r * 0.72, 0.11, 8, 28), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }), rings);
    for (let i = 1; i <= rings; i++) {
      const c = points[i]!, prev = points[i - 1]!;
      const m = new THREE.Matrix4();
      // Face along the path from the previous ring.
      const yaw = Math.atan2(c.x - prev.x, c.z - prev.z);
      m.compose(new THREE.Vector3(c.x, c.y, c.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
      this.base.push(m);
      this.mesh.setColorAt(i - 1, C_LATER);
    }
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.paint();
  }

  get rings() { return this.points.length - 1; }
  get start() { return this.points[0]!; }
  get best() { return bestTime(this.map); }
  /** Yaw that faces the first ring from the start. */
  get startYaw() { const a = this.points[0]!, b = this.points[1]!; return Math.atan2(-(b.x - a.x), -(b.z - a.z)); }

  reset() {
    this.next = 1;
    this.startAt = -1;
    this.finished = null;
    this.paint();
  }

  elapsed(now: number) { return this.finished ?? (this.startAt < 0 ? 0 : now - this.startAt); }

  /** Advance with the player's position. Returns what happened this frame. */
  update(pos: Vec3, now: number, dt: number): "ring" | "finish" | null {
    this.t += dt;
    this.pulse();
    if (this.finished !== null) return null;
    // The clock starts when you leave the start spot.
    if (this.startAt < 0 && this.next === 1 && Math.hypot(pos.x - this.start.x, pos.z - this.start.z) > 1.2) this.startAt = now;
    const ring = this.points[this.next];
    if (!ring || !inRing(pos, ring)) return null;
    if (this.startAt < 0) this.startAt = now;
    this.next++;
    if (this.next > this.rings) {
      this.finished = now - this.startAt;
      const pb = this.best;
      if (pb === null || this.finished < pb) saveBest(this.map, this.finished);
      this.paint();
      return "finish";
    }
    this.paint();
    return "ring";
  }

  /** Was the last finish a new best? (Call right after "finish".) */
  isBest(prev: number | null) { return this.finished !== null && (prev === null || this.finished < prev); }

  private paint() {
    for (let i = 0; i < this.rings; i++) {
      const idx = i + 1;
      this.mesh.setColorAt(i, idx === this.rings ? C_FINISH : idx === this.next ? C_NEXT : C_LATER);
      const m = this.base[i]!.clone();
      // Passed rings vanish.
      if (idx < this.next) m.scale(new THREE.Vector3(0, 0, 0));
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private pulse() {
    const i = this.next - 1;
    if (i < 0 || i >= this.rings || this.finished !== null) return;
    const s = 1 + Math.sin(this.t * 5) * 0.06;
    const m = this.base[i]!.clone().multiply(new THREE.Matrix4().makeScale(s, s, s));
    this.mesh.setMatrixAt(i, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
