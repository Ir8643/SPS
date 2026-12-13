import * as THREE from "three";
import { GRAPPLE, type Vec3 } from "@sps/shared";

/** Grapple ropes: one thin line per player on a hook. Unlit, no lights. */
export class Ropes {
  readonly root = new THREE.Group();
  private ropes = new Map<string, { line: THREE.Line; at: Vec3; left: number }>();
  private mat = new THREE.LineBasicMaterial({ color: 0x2b2b2b });

  /** Someone's hook bit at a point. */
  attach(id: string, at: Vec3) {
    let r = this.ropes.get(id);
    if (!r) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(geo, this.mat);
      line.frustumCulled = false;
      this.root.add(line);
      r = { line, at, left: 0 };
      this.ropes.set(id, r);
    }
    r.at = { ...at };
    r.left = GRAPPLE.maxTime + 0.1;
  }

  detach(id: string) {
    const r = this.ropes.get(id);
    if (!r) return;
    this.root.remove(r.line);
    r.line.geometry.dispose();
    this.ropes.delete(id);
  }

  /** Stretch each rope from its player's hand to the anchor; drop ropes whose player arrived or let go. */
  update(dt: number, handOf: (id: string) => Vec3 | null) {
    for (const [id, r] of this.ropes) {
      r.left -= dt;
      const hand = handOf(id);
      if (!hand || r.left <= 0 || Math.hypot(hand.x - r.at.x, hand.y - r.at.y, hand.z - r.at.z) < GRAPPLE.release) { this.detach(id); continue; }
      const p = r.line.geometry.attributes.position as THREE.BufferAttribute;
      p.setXYZ(0, hand.x, hand.y, hand.z);
      p.setXYZ(1, r.at.x, r.at.y, r.at.z);
      p.needsUpdate = true;
    }
  }

  dispose() {
    for (const id of [...this.ropes.keys()]) this.detach(id);
    this.mat.dispose();
  }
}
