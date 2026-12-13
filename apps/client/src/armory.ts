import * as THREE from "three";
import { withAttachment, type AttachmentId } from "@sps/shared";
import { closeTtk, weapon, type WeaponId } from "@sps/shared";
import { ViewModel } from "./viewmodel.ts";
import { loadAssets } from "./assets.ts";
import { tickCamo } from "./camo.ts";

/** A saved class: everything you spawn with. */
export interface ClassSlot {
  name: string;
  primary: string;
  secondary: string;
  lethal: string;
  tactical: string;
  perks: string[];
}

export const DEFAULT_CLASSES: ClassSlot[] = [
  { name: "Assault", primary: "vanta", secondary: "hammer", lethal: "shard", tactical: "fog", perks: ["quickdraw", "secondwind", "resupply"] },
  { name: "Breacher", primary: "hornet", secondary: "spur", lethal: "limpet", tactical: "daze", perks: ["fleetfoot", "flakweave", "ghostline"] },
  { name: "Marksman", primary: "lantern", secondary: "hammer", lethal: "snare", tactical: "tesla", perks: ["steadyhand", "bandolier", "anchor"] },
];

/** Turntable preview of a gun with its optic and camo, in its own small renderer. */
export class GunPreview {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  private vm = new ViewModel();
  private raf = 0;
  private last = performance.now();
  private spin = 0;
  private dragging = false;
  private wantId: WeaponId = "vanta";
  private wantCamo = "factory";

  constructor(private readonly canvas: HTMLCanvasElement) {}

  start() {
    if (this.renderer) return;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    } catch { return; }
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 2);
    const rim = new THREE.DirectionalLight(0xf97316, 1.6);
    rim.position.set(-2, 1, -2);
    this.scene.add(key, rim, this.vm.root);
    this.camera.position.set(0, 0.12, 1.45);
    this.camera.lookAt(0, 0, 0);
    // Drag to turn the gun.
    let lastX = 0;
    this.canvas.onpointerdown = (e) => { this.dragging = true; lastX = e.clientX; this.canvas.setPointerCapture(e.pointerId); };
    this.canvas.onpointermove = (e) => { if (this.dragging) { this.spin += (e.clientX - lastX) * 0.012; lastX = e.clientX; } };
    this.canvas.onpointerup = () => { this.dragging = false; };
    void loadAssets().then(() => { this.vm.setWeapon(this.wantId, this.wantCamo); this.frameGun(); });
    this.loop();
  }

  show(id: WeaponId, camo: string) {
    this.wantId = id;
    this.wantCamo = camo;
    this.vm.setWeapon(id, camo);
    this.frameGun();
  }

  /** Centre the gun and fit it to the view. */
  private frameGun() {
    this.vm.update(0, { ads: 1, bob: 0, speed: 0, reload: -1, sprinting: false, swapT: 0 });
    this.vm.root.position.set(0, 0, 0);
    this.vm.root.rotation.set(0, 0, 0);
    // The render loop drives root.matrix by hand; measure from a clean matrix, not last frame's spin.
    this.vm.root.matrix.identity();
    this.vm.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.vm.root);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    this.vm.root.userData.center = c;
    this.camera.position.set(0, size * 0.12, Math.max(0.6, size * 1.6));
    this.camera.lookAt(0, 0, 0);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const r = this.renderer;
    if (!r || !this.canvas.isConnected || this.canvas.offsetParent === null) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * r.getPixelRatio()) || this.canvas.height !== Math.round(h * r.getPixelRatio())) {
      r.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    }
    if (!this.dragging) this.spin += dt * 0.5;
    tickCamo(dt);
    // Spin around the gun's own centre: a side-on view that swings to three-quarters.
    const c = (this.vm.root.userData.center as THREE.Vector3 | undefined) ?? new THREE.Vector3();
    const pivot = new THREE.Matrix4().makeRotationY(Math.PI / 2 + Math.sin(this.spin) * 0.9).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    this.vm.root.matrixAutoUpdate = false;
    this.vm.root.matrix.copy(pivot);
    this.vm.root.matrixWorldNeedsUpdate = true;
    r.render(this.scene, this.camera);
  };

  stop() {
    cancelAnimationFrame(this.raf);
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.scene.clear();
  }
}

/** Plain-number stat lines for the selected gun. */
export function gunStats(id: WeaponId, att?: AttachmentId | null): string {
  const w = withAttachment(weapon(id), att);
  const row = (k: string, v: string) => `<div><span>${k}</span><b>${v}</b></div>`;
  return [
    `<h3 style="margin-top:0">${w.name}</h3><div class="muted">${w.type} &middot; ${w.role}</div>`,
    `<div class="statlines">`,
    row("Damage", `${w.damage[0]}${w.pellets ? ` x${w.pellets}` : ""} → ${w.damage[1]}${w.pellets ? ` x${w.pellets}` : ""}`),
    row("Fire rate", `${w.rpm} rpm`),
    row("Range", `${w.range[0]} to ${w.range[1]} m`),
    row("Magazine", `${w.mag}`),
    row("Aim time", `${w.adsMs} ms`),
    row("Close TTK", `${Math.round(closeTtk(w))} ms`),
    `</div>`,
  ].join("");
}
