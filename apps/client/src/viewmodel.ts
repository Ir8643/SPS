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
  lantern: "scope", sable: "scope", quill: "scope", longbow: "scope",
  breaker: "iron", mauler: "reddot",
  hammer: "iron", warden: "iron", spur: "iron", burnout: "iron", knife: "iron",
};

/** Guns with their own model instead of their class's. */
const MODEL_BY_ID: Partial<Record<WeaponId, GunModelName>> = { warden: "Revolver", sable: "AK" };

const MODEL: Record<WeaponClass, GunModelName> = {
  ar: "AK", smg: "SMG", lmg: "ShortCannon", dmr: "Sniper_2", sniper: "Sniper", shotgun: "Shotgun",
  pistol: "Pistol", launcher: "RocketLauncher", melee: "Knife_1",
};
/** Overall length in meters for each class, so every model reads at a believable size. */
const LENGTH: Record<WeaponClass, number> = { ar: 0.78, smg: 0.58, lmg: 0.92, dmr: 0.98, sniper: 1.08, shotgun: 0.92, pistol: 0.24, launcher: 1.0, melee: 0.3 };

/** Distance from the eye to the sight when fully aimed. */
const EYE_RELIEF: Record<SightKind, number> = { iron: 0.16, reddot: 0.2, holo: 0.2, scope: 0.12 };

/** A world-size model of a gun for dropped weapons, centred on its middle, barrel down -Z. */
export function pickupModel(id: WeaponId): THREE.Object3D {
  const w = weapon(id);
  const body = gunModel(MODEL_BY_ID[w.id] ?? MODEL[w.cls]);
  const holder = new THREE.Group();
  if (!body) {
    holder.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, LENGTH[w.cls]), new THREE.MeshLambertMaterial({ color: 0x334155 })));
    return holder;
  }
  const raw = new THREE.Box3().setFromObject(body);
  body.scale.setScalar(LENGTH[w.cls] / Math.max(0.01, raw.max.z - raw.min.z));
  const box = new THREE.Box3().setFromObject(body);
  body.position.sub(box.getCenter(new THREE.Vector3()));
  holder.add(body);
  return holder;
}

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
const INSPECT_TIME = 2.6;
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** A bump centred on c with half-width w, 0 outside. */
const pulse = (x: number, c: number, w: number) => Math.max(0, 1 - Math.abs(x - c) / w);

export interface VmPose {
  ads: number;
  bob: number;
  speed: number;
  /** Reload progress 0..1, or -1 when not reloading. */
  reload: number;
  sprinting: boolean;
  swapT: number;
  mantle?: number;
  /** Camera turn this frame, radians. */
  lookYaw?: number;
  lookPitch?: number;
  /** Sideways speed relative to the view, m/s (positive right). */
  lateral?: number;
  grounded?: boolean;
  firing?: boolean;
}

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
  private kickYaw = 0;
  private kickRoll = 0;
  private time = 0;
  private sprintAmt = 0;
  private airAmt = 0;
  private swayX = 0;
  private swayY = 0;
  private strafe = 0;
  private landY = 0;
  private landV = 0;
  private inspectT = 0;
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
    const body = w.cls === "melee" ? null : gunModel(MODEL_BY_ID[w.id] ?? MODEL[w.cls]);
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
    // A little random twist on every shot so sustained fire looks alive.
    this.kickYaw += (Math.random() - 0.5) * 0.03;
    this.kickRoll += (Math.random() - 0.5) * 0.05;
  }
  meleeSwing() { this.swing = 0.3; }
  /** Landing impact, 0..1. */
  land(amount: number) { this.landV -= Math.min(1, amount) * 0.9; }
  /** Turn the gun over to look at it. Cancelled by firing, aiming or reloading. */
  inspect() { if (this.inspectT <= 0) this.inspectT = INSPECT_TIME; }

  update(dt: number, pose: VmPose) {
    const { ads, bob, speed, reload, sprinting, swapT, mantle = 0 } = pose;
    this.kickZ *= Math.exp(-dt * 18);
    this.kickRot *= Math.exp(-dt * 14);
    this.kickYaw *= Math.exp(-dt * 12);
    this.kickRoll *= Math.exp(-dt * 10);
    this.flashT -= dt;
    this.swing = Math.max(0, this.swing - dt);
    this.time += dt;
    this.flash.visible = this.flashT > 0;
    this.flash.scale.setScalar(0.8 + Math.random() * 0.8);
    this.flashLight.intensity = this.flashT > 0 ? 3 : 0;

    // Smooth blends instead of snapping between poses.
    const ease = (cur: number, target: number, rate: number) => cur + (target - cur) * Math.min(1, dt * rate);
    this.sprintAmt = ease(this.sprintAmt, sprinting ? 1 : 0, 9);
    this.airAmt = ease(this.airAmt, pose.grounded === false ? 1 : 0, 8);
    // Look sway: the gun trails behind the camera, then springs back.
    const lookYaw = pose.lookYaw ?? 0, lookPitch = pose.lookPitch ?? 0;
    const limit = 0.08 * (1 - ads * 0.85);
    this.swayX = ease(this.swayX, Math.max(-limit, Math.min(limit, -lookYaw * 0.6)), 10);
    this.swayY = ease(this.swayY, Math.max(-limit, Math.min(limit, lookPitch * 0.6)), 10);
    this.strafe = ease(this.strafe, (pose.lateral ?? 0) / 7, 8);
    // Landing: a damped spring that dips the gun and brings it back.
    this.landV += (-this.landY * 120 - this.landV * 14) * dt;
    this.landY += this.landV * dt;
    if (pose.firing || ads > 0.2 || reload >= 0) this.inspectT = 0;
    this.inspectT = Math.max(0, this.inspectT - dt);

    const aim = new THREE.Vector3(0, 0, -this.relief);
    const e = ads * ads * (3 - 2 * ads);
    const p = HIP.clone().lerp(aim, e);
    const hip = 1 - e;
    const bobAmt = (1 - ads * 0.95) * Math.min(speed / 7, 1.3) * (1 - this.airAmt);
    // Figure-eight bob, bigger while sprinting.
    const big = 1 + this.sprintAmt * 1.6;
    p.x += Math.sin(bob) * 0.012 * bobAmt * big;
    p.y += Math.abs(Math.cos(bob)) * 0.012 * bobAmt * big;
    // Idle breathing, much smaller when aiming.
    const breathe = 1 - ads * 0.8;
    p.x += Math.sin(this.time * 0.9) * 0.0025 * breathe;
    p.y += Math.sin(this.time * 1.7) * 0.002 * breathe;
    p.z += this.kickZ * (1 - ads * 0.6);
    p.x += this.swayX * 0.25 * hip - this.strafe * 0.012;
    p.y += this.swayY * 0.2 * hip + this.landY * 0.06 + this.airAmt * 0.012 * hip;
    // Sprint: gun swings down and across.
    p.x -= this.sprintAmt * 0.01;
    p.y -= this.sprintAmt * 0.03;
    p.z += this.sprintAmt * 0.04;
    if (swapT > 0) p.y -= swapT * 1.2;
    // Hands drop and tuck while climbing.
    p.y -= mantle * 0.22;
    p.x += mantle * 0.06;

    // Reload choreography on the gun itself: tip in, mag out, slap in, rack, back up.
    let rx = 0, ry = 0, rz = 0;
    if (reload >= 0) {
      const r = reload;
      const tipIn = smooth(Math.min(1, r / 0.18)) * (1 - smooth(Math.max(0, (r - 0.82) / 0.18)));
      rx += tipIn * 0.12;
      rz += tipIn * 0.28;
      p.y -= tipIn * 0.06;
      p.x -= tipIn * 0.03;
      // Mag out jolt at 30%, mag in slap at 60%, charging handle at 80%.
      rx += pulse(r, 0.3, 0.08) * -0.08;
      rx += pulse(r, 0.6, 0.06) * 0.08;
      p.y += pulse(r, 0.6, 0.06) * 0.015;
      ry += pulse(r, 0.8, 0.07) * 0.18;
      p.z += pulse(r, 0.8, 0.07) * 0.02;
    }
    if (this.inspectT > 0) {
      const t = 1 - this.inspectT / INSPECT_TIME;
      const k = smooth(Math.min(1, t / 0.2)) * (1 - smooth(Math.max(0, (t - 0.8) / 0.2)));
      // Turn it to show the side, then tilt to show the top.
      ry += k * (0.9 + Math.sin(t * Math.PI * 2) * 0.15);
      rz += k * (t > 0.5 ? -0.6 * smooth((t - 0.5) / 0.3) : 0.3);
      rx += k * 0.15;
      p.x -= k * 0.03;
      p.z -= k * 0.1;
      p.y += k * 0.02;
    }
    this.gun.rotation.set(rx, ry, rz);
    this.root.position.copy(p);
    // Recoil rotates the gun around the sight, so the reticle stays centred while the gun kicks.
    this.root.rotation.set(
      this.kickRot * (1 - ads * 0.7) + HIP_PITCH * hip - this.sprintAmt * 0.08 + this.swayY * hip - this.landY * 0.04,
      HIP_YAW * hip + this.sprintAmt * 0.45 + this.swayX * hip + this.kickYaw * (1 - ads * 0.8),
      this.sprintAmt * 0.3 + mantle * 0.5 - this.strafe * 0.06 * (1 - ads * 0.7) + this.kickRoll * (1 - ads * 0.8) + Math.sin(bob) * 0.02 * this.sprintAmt,
    );
    this.root.rotation.x += mantle * 0.6;
    if (this.swing > 0) {
      const t = 1 - this.swing / 0.3;
      this.root.rotation.y = Math.sin(t * Math.PI) * -1.2;
      this.root.position.x -= Math.sin(t * Math.PI) * 0.2;
    }
  }
}
