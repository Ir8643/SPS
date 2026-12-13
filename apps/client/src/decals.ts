import * as THREE from "three";
import type { Box, Vec3 } from "@sps/shared";

/** Bullet holes from your own shots: one instanced mesh (a single draw call), oldest reused first. */
export class Decals {
  private mesh: THREE.InstancedMesh;
  private next = 0;
  private used = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private v = new THREE.Vector3();
  private n = new THREE.Vector3();
  private static readonly Z = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene, private boxes: readonly Box[], private max = 48) {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, "rgba(10,10,10,1)");
    grad.addColorStop(0.35, "rgba(25,22,20,0.95)");
    grad.addColorStop(0.6, "rgba(60,55,50,0.45)");
    grad.addColorStop(1, "rgba(60,55,50,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14, 0.14), mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  /** Which way the surface at p faces: the floor, or the nearest face of the box it sits on. */
  private normalAt(p: Vec3): THREE.Vector3 | null {
    if (p.y < 0.02) return this.n.set(0, 1, 0);
    const e = 0.03;
    for (const b of this.boxes) {
      if (p.x < b.min.x - e || p.x > b.max.x + e || p.y < b.min.y - e || p.y > b.max.y + e || p.z < b.min.z - e || p.z > b.max.z + e) continue;
      const faces: Array<[number, number, number, number]> = [
        [Math.abs(p.x - b.min.x), -1, 0, 0], [Math.abs(p.x - b.max.x), 1, 0, 0],
        [Math.abs(p.y - b.min.y), 0, -1, 0], [Math.abs(p.y - b.max.y), 0, 1, 0],
        [Math.abs(p.z - b.min.z), 0, 0, -1], [Math.abs(p.z - b.max.z), 0, 0, 1],
      ];
      faces.sort((a, c) => a[0] - c[0]);
      const f = faces[0]!;
      if (f[0] > e) continue;
      return this.n.set(f[1], f[2], f[3]);
    }
    return null;
  }

  add(p: Vec3) {
    const n = this.normalAt(p);
    if (!n) return;
    this.q.setFromUnitVectors(Decals.Z, n);
    // A random spin so holes don't all look the same.
    this.q.multiply(new THREE.Quaternion().setFromAxisAngle(Decals.Z, Math.random() * Math.PI * 2));
    const k = 0.75 + Math.random() * 0.5;
    this.s.set(k, k, k);
    this.v.set(p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01);
    this.m.compose(this.v, this.q, this.s);
    this.mesh.setMatrixAt(this.next, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.next = (this.next + 1) % this.max;
    this.used = Math.min(this.max, this.used + 1);
    this.mesh.count = this.used;
  }

  clear() { this.next = 0; this.used = 0; this.mesh.count = 0; }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.MeshBasicMaterial).map?.dispose();
    (this.mesh.material as THREE.MeshBasicMaterial).dispose();
  }
}
