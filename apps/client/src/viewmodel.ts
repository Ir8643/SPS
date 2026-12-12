import { applyCamo } from "./camo.ts";
import * as THREE from "three";
import { weapon, type WeaponClass, type WeaponId } from "@sps/shared";
import { gunModel, type GunModelName } from "./assets.ts";

export type SightKind = "iron" | "reddot" | "holo" | "scope";

/** Optic on each gun. Scoped guns switch to the full-screen scope overlay at full ADS. */
export const SIGHTS: Record<WeaponId, SightKind> = {
  vanta: "reddot", kestrel: "iron", ferro: "holo", tallis: "holo",
  wisp: "reddot", hornet: "iron", ratchet: "holo",
  bulwark: "holo", grinder: "reddot",
  lantern: "scope", quill: "scope", longbow: "scope",
  breaker: "iron", mauler: "reddot",
  hammer: "iron", spur: "iron", burnout: "iron", knife: "iron",
};

const MODEL: Record<WeaponClass, GunModelName> = {
  ar: "AK", smg: "SMG", lmg: "ShortCannon", dmr: "Sniper_2", sniper: "Sniper", shotgun: "Shotgun",
  pistol: "Pistol", launcher: "RocketLauncher", melee: "Knife_1",
};
/** Overall length in meters for each class, so every model reads at a believable size. */
const LENGTH: Record<WeaponClass, number> = { ar: 0.78, smg: 0.58, lmg: 0.92, dmr: 0.98, sniper: 1.08, shotgun: 0.92, pistol: 0.24, launcher: 1.0, melee: 0.3 };

/** Distance from the eye to the sight when fully aimed. */
const EYE_RELIEF: Record<SightKind, number> = { iron: 0.16, reddot: 0.2, holo: 0.2, scope: 0.12 };

const HIP = new THREE.Vector3(0.11, -0.07, -0.2);
/** At the hip the gun is angled slightly out and down so it lies along the bottom right of the screen. */
const HIP_YAW = -0.1, HIP_PITCH = -0.05;
const reticleCache = new Map<string, THREE.Texture>();

function reticle(kind: "reddot" | "holo"): THREE.Texture {
  let tex = reticleCache.get(kind);
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.shadowColor = "#ff2a2a";
  g.shadowBlur = 8;
  g.fillStyle = g.strokeStyle = "#ff3b30";
  if (kind === "reddot") {
    g.beginPath(); g.arc(64, 64, 5, 0, Math.PI * 2); g.fill();
  } else {
    g.lineWidth = 4;
    g.beginPath(); g.arc(64, 64, 34, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(64, 64, 4, 0, Math.PI * 2); g.fill();
    for (const [x, y, w, h] of [[62, 14, 4, 14], [62, 100, 4, 14], [14, 62, 14, 4], [100, 62, 14, 4]] as const) g.fillRect(x, y, w, h);
  }
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  reticleCache.set(kind, tex);
  return tex;
}

/** Scan the model's vertices for the top of the receiver (middle of the gun) and the muzzle. */
function measure(obj: THREE.Object3D) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const len = box.max.z - box.min.z;
  let top = -Infinity, muzzleY = 0, muzzleN = 0, frontTop = -Infinity;
  const v = new THREE.Vector3();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const f = (v.z - box.min.z) / len; // 0 = muzzle, 1 = stock
      if (f > 0.35 && f < 0.65) top = Math.max(top, v.y);
      if (f < 0.04) { muzzleY += v.y; muzzleN++; }
      if (f < 0.08) frontTop = Math.max(frontTop, v.y);
    }
  });
  if (!Number.isFinite(top)) top = box.max.y;
  return { box, top, frontTop: Number.isFinite(frontTop) ? frontTop : top, muzzle: new THREE.Vector3(0, muzzleN ? muzzleY / muzzleN : top, box.min.z) };
}

/** First-person gun: a CC0 model with an optic, positioned so the optic lines up with the eye when aiming. */
export class ViewModel {
  root = new THREE.Group();
  private gun = new THREE.Group();
  private flash: THREE.Mesh;
  private flashLight: THREE.PointLight;
  private current: WeaponId | null = null;
  private currentCamo = "factory";
  private relief = 0.2;
  private kickZ = 0;
  private kickRot = 0;
  private flashT = 0;
  private swing = 0;
  sight: SightKind = "iron";

  constructor() {
    this.root.add(this.gun);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 }));
    this.flashLight = new THREE.PointLight(0xffb84d, 0, 6);
    this.root.add(this.flashLight);
  }

  setWeapon(id: WeaponId, camo = "factory") {
    if (this.current === id && this.currentCamo === camo) return;
    this.current = id;
    this.currentCamo = camo;
    this.gun.clear();
    const w = weapon(id);
    this.sight = SIGHTS[id];
    this.relief = EYE_RELIEF[this.sight];
    const body = w.cls === "melee" ? null : gunModel(MODEL[w.cls]);
    const content = new THREE.Group();
    let aim: THREE.Vector3;
    let muzzle: THREE.Vector3;
    if (body) {
      const raw = new THREE.Box3().setFromObject(body);
      const k = LENGTH[w.cls] / (raw.max.z - raw.min.z);
      // The toon models are chunky; slim them so they read like real guns in first person.
      body.scale.set(k * 0.72, k * 0.72, k);
      applyCamo(body, camo, 6 / (raw.max.z - raw.min.z));
      content.add(body);
      const m = measure(content);
      muzzle = m.muzzle;
      aim = this.addSight(content, m.top, m.frontTop, m.box, w.cls);
    } else {
      this.knife(content);
      aim = new THREE.Vector3(0, 0.05, 0);
      muzzle = new THREE.Vector3(0, 0, -0.3);
    }
    // Put the aim point at the gun group's origin: aiming then just moves the group onto the eye line.
    content.position.copy(aim).negate();
    this.gun.add(content);
    this.flash.position.copy(muzzle).sub(aim);
    this.flashLight.position.copy(this.flash.position);
    this.gun.add(this.flash);
    this.flash.visible = false;
  }

  /** Builds the optic on top of the receiver and returns the point that must sit on the eye line. */
  private addSight(parent: THREE.Group, top: number, frontTop: number, box: THREE.Box3, cls: WeaponClass): THREE.Vector3 {
    const len = box.max.z - box.min.z;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.45, metalness: 0.6 });
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, mat: THREE.Material = dark, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      parent.add(m);
      return m;
    };
    const zMount = box.min.z + len * 0.62;
    switch (this.sight) {
      case "scope": {
        // The kit's rifles carry their own scope; aim through its centre.
        return new THREE.Vector3(0, box.max.y - 0.025, zMount);
      }
      case "reddot": {
        const h = 0.05;
        add(new THREE.BoxGeometry(0.026, h - 0.012, 0.045), 0, top + (h - 0.012) / 2, zMount);
        const tube = add(new THREE.CylinderGeometry(0.02, 0.02, 0.055, 16, 1, true), 0, top + h, zMount, dark, Math.PI / 2);
        (tube.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        add(new THREE.RingGeometry(0.018, 0.021, 20), 0, top + h, zMount - 0.0275);
        const lens = add(new THREE.CircleGeometry(0.019, 20), 0, top + h, zMount - 0.02, new THREE.MeshBasicMaterial({ color: 0x88aacc, transparent: true, opacity: 0.12, depthWrite: false }));
        lens.renderOrder = 1;
        const dot = add(new THREE.PlaneGeometry(0.036, 0.036), 0, top + h, zMount - 0.021, new THREE.MeshBasicMaterial({ map: reticle("reddot"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        dot.renderOrder = 2;
        return new THREE.Vector3(0, top + h, zMount + 0.03);
      }
      case "holo": {
        const h = 0.04, w = 0.05, t = 0.006, lift = 0.02;
        add(new THREE.BoxGeometry(w * 0.8, 0.012 + lift, 0.075), 0, top + (0.012 + lift) / 2, zMount);
        add(new THREE.BoxGeometry(t, h + 0.012, 0.03), -w / 2, top + lift + 0.012 + h / 2, zMount - 0.015);
        add(new THREE.BoxGeometry(t, h + 0.012, 0.03), w / 2, top + lift + 0.012 + h / 2, zMount - 0.015);
        add(new THREE.BoxGeometry(w + t, t, 0.03), 0, top + lift + 0.018 + h, zMount - 0.015);
        const cy = top + lift + 0.012 + h / 2;
        const glass = add(new THREE.PlaneGeometry(w, h), 0, cy, zMount - 0.02, new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.14, depthWrite: false }));
        glass.renderOrder = 1;
        const ret = add(new THREE.PlaneGeometry(0.04, 0.04), 0, cy, zMount - 0.021, new THREE.MeshBasicMaterial({ map: reticle("holo"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        ret.renderOrder = 2;
        return new THREE.Vector3(0, cy, zMount + 0.03);
      }
      default: {
        // Iron sights: rear notch near the back, a post at the front, tops level.
        const post = cls === "pistol" ? 0.012 : 0.022;
        const rearZ = box.min.z + len * (cls === "pistol" ? 0.9 : 0.7);
        const frontZ = box.min.z + len * 0.04;
        const notch = cls === "pistol" ? 0.006 : 0.008;
        for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.008, post, 0.012), s * (notch / 2 + 0.004), top + post / 2, rearZ);
        add(new THREE.BoxGeometry(notch * 2 + 0.016, post * 0.45, 0.012), 0, top + post * 0.22, rearZ);
        const base = Math.min(frontTop, top);
        add(new THREE.BoxGeometry(0.005, top + post - base, 0.008), 0, (top + post + base) / 2, frontZ);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0x9dff7a, toneMapped: false });
        add(new THREE.SphereGeometry(0.0022, 6, 4), 0, top + post - 0.002, frontZ - 0.004, dotMat);
        return new THREE.Vector3(0, top + post - 0.002, rearZ);
      }
    }
  }

  private knife(parent: THREE.Group) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.8 });
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.12), wood);
    handle.position.set(0, 0, 0.05);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.04, 0.22), new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.25 }));
    blade.position.set(0, 0.01, -0.12);
    blade.rotation.x = 0.1;
    parent.add(handle, blade);
  }

  fire() {
    this.kickZ = 0.05;
    this.kickRot = 0.06;
    this.flashT = 0.05;
  }
  meleeSwing() { this.swing = 0.3; }

  update(dt: number, ads: number, bob: number, speed: number, reloading: boolean, sprinting: boolean, swapT: number, mantle = 0) {
    this.kickZ *= Math.exp(-dt * 18);
    this.kickRot *= Math.exp(-dt * 14);
    this.flashT -= dt;
    this.swing = Math.max(0, this.swing - dt);
    this.flash.visible = this.flashT > 0;
    this.flash.scale.setScalar(0.8 + Math.random() * 0.8);
    this.flashLight.intensity = this.flashT > 0 ? 3 : 0;
    const aim = new THREE.Vector3(0, 0, -this.relief);
    const e = ads * ads * (3 - 2 * ads);
    const p = HIP.clone().lerp(aim, e);
    const bobAmt = (1 - ads * 0.95) * Math.min(speed / 7, 1.3);
    p.x += Math.sin(bob) * 0.012 * bobAmt;
    p.y += Math.abs(Math.cos(bob)) * 0.012 * bobAmt;
    p.z += this.kickZ * (1 - ads * 0.6);
    if (reloading) p.y -= 0.12;
    if (swapT > 0) p.y -= swapT * 1.2;
    // Hands drop and tuck while climbing.
    p.y -= mantle * 0.22;
    p.x += mantle * 0.06;
    this.root.position.copy(p);
    // Recoil rotates the gun around the sight, so the reticle stays centred while the gun kicks.
    const hip = 1 - e;
    this.root.rotation.set(
      this.kickRot * (1 - ads * 0.7) + HIP_PITCH * hip + (sprinting ? -0.35 : 0) + (reloading ? 0.4 : 0),
      HIP_YAW * hip + (sprinting ? 0.5 : 0),
      (sprinting ? 0.25 : 0) + mantle * 0.5,
    );
    this.root.rotation.x += mantle * 0.6;
    if (this.swing > 0) {
      const t = 1 - this.swing / 0.3;
      this.root.rotation.y = Math.sin(t * Math.PI) * -1.2;
      this.root.position.x -= Math.sin(t * Math.PI) * 0.2;
    }
  }
}
