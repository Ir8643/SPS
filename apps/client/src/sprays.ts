import * as THREE from "three";
import { SPRAY, type Vec3 } from "@sps/shared";
import { cardDef } from "./profile.ts";

/** Draw a spray tag: a paint splat in the card's colours with its emblem and the player's name. */
export function sprayCanvas(cardId: string, name: string, size = 256): HTMLCanvasElement {
  const d = cardDef(cardId);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const seed = [...cardId + name].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const rnd = (i: number) => { const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x); };
  const cx = size / 2, cy = size * 0.46, r = size * 0.3;
  // Splat: a lumpy blob, a few flecks and two drips.
  g.fillStyle = d.colors[1];
  g.beginPath();
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const rr = r * (0.88 + rnd(i) * 0.22);
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.fill();
  for (let i = 0; i < 9; i++) {
    const a = rnd(40 + i) * Math.PI * 2, dist = r * (1.1 + rnd(60 + i) * 0.35);
    g.beginPath();
    g.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, size * (0.008 + rnd(80 + i) * 0.018), 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 2; i++) {
    const x = cx + (rnd(100 + i) - 0.5) * r * 1.2, w = size * 0.022;
    g.fillRect(x - w / 2, cy + r * 0.6, w, r * (0.55 + rnd(110 + i) * 0.5));
    g.beginPath();
    g.arc(x, cy + r * 0.6 + r * (0.55 + rnd(110 + i) * 0.5), w * 0.8, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = d.colors[0];
  g.beginPath();
  g.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `bold ${Math.round(r * 0.95)}px system-ui, sans-serif`;
  g.fillText(d.emblem, cx, cy + r * 0.04);
  g.font = `900 ${Math.round(size * 0.085)}px system-ui, sans-serif`;
  g.lineWidth = size * 0.02;
  g.strokeStyle = d.colors[1];
  const label = name.toUpperCase().slice(0, 14);
  g.strokeText(label, cx, size * 0.9);
  g.fillText(label, cx, size * 0.9);
  return c;
}

/** Spray tags on the map: one per player, the newest replaces the old one. Unlit, no lights. */
export class Sprays {
  readonly root = new THREE.Group();
  private byPlayer = new Map<string, { mesh: THREE.Mesh; age: number }>();
  private textures = new Map<string, THREE.Texture>();
  private geo = new THREE.PlaneGeometry(SPRAY.size, SPRAY.size);

  private texture(card: string, name: string) {
    const key = `${card}|${name}`;
    let t = this.textures.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(sprayCanvas(card, name, 128));
      t.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(key, t);
    }
    return t;
  }

  add(by: string, card: string, name: string, at: Vec3, n: Vec3) {
    this.remove(by);
    const mat = new THREE.MeshBasicMaterial({ map: this.texture(card, name), transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(this.geo, mat);
    const normal = new THREE.Vector3(n.x, n.y, n.z);
    mesh.position.set(at.x, at.y, at.z).addScaledVector(normal, 0.015);
    // Keep the tag upright on walls; on floors and ceilings turn it to face where it came from.
    if (Math.abs(n.y) > 0.5) mesh.rotation.x = n.y > 0 ? -Math.PI / 2 : Math.PI / 2;
    else mesh.lookAt(mesh.position.clone().add(normal));
    mesh.scale.setScalar(0.01);
    mesh.renderOrder = 1;
    this.root.add(mesh);
    this.byPlayer.set(by, { mesh, age: 0 });
  }

  remove(by: string) {
    const old = this.byPlayer.get(by);
    if (!old) return;
    this.root.remove(old.mesh);
    (old.mesh.material as THREE.Material).dispose();
    this.byPlayer.delete(by);
  }

  /** Pop the newest sprays in. */
  update(dt: number) {
    for (const s of this.byPlayer.values()) {
      if (s.age >= 0.25) continue;
      s.age += dt;
      const k = Math.min(1, s.age / 0.25);
      s.mesh.scale.setScalar(0.3 + 0.7 * (1 - (1 - k) * (1 - k)));
    }
  }

  dispose() {
    for (const id of [...this.byPlayer.keys()]) this.remove(id);
    for (const t of this.textures.values()) t.dispose();
    this.geo.dispose();
  }
}
