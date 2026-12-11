import * as THREE from "three";
import { weapon, type WeaponId } from "@sps/shared";

/** First-person gun built from boxes, sized by weapon class. */
export class ViewModel {
  root = new THREE.Group();
  private gun = new THREE.Group();
  private flash: THREE.Mesh;
  private flashLight: THREE.PointLight;
  private current: WeaponId | null = null;
  private kickZ = 0;
  private kickRot = 0;
  private flashT = 0;
  private swing = 0;

  constructor() {
    this.root.add(this.gun);
    // Keep the whole model in front of the camera, sights on the eye line when aiming.
    this.gun.position.set(0, 0, -0.2);
    this.gun.scale.setScalar(0.75);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 }));
    this.flashLight = new THREE.PointLight(0xffb84d, 0, 6);
    this.root.add(this.flashLight);
  }

  setWeapon(id: WeaponId) {
    if (this.current === id) return;
    this.current = id;
    this.gun.clear();
    const w = weapon(id);
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.5, metalness: 0.6 });
    const accent = new THREE.MeshStandardMaterial({ color: w.cls === "launcher" ? 0x556b2f : 0x3a3f47, roughness: 0.7 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 });
    const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m = dark) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
      mesh.position.set(x, y, z);
      this.gun.add(mesh);
      return mesh;
    };
    const len = { ar: 0.62, smg: 0.42, lmg: 0.78, dmr: 0.8, sniper: 0.95, shotgun: 0.75, pistol: 0.2, launcher: 1.0, melee: 0.25 }[w.cls];
    if (w.cls === "melee") {
      box(0.03, 0.03, 0.12, 0, 0, 0.05, wood);
      const blade = box(0.01, 0.04, 0.22, 0, 0.01, -0.12, new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.25 }));
      blade.rotation.x = 0.1;
    } else if (w.cls === "launcher") {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, len, 12), accent);
      tube.rotation.x = Math.PI / 2;
      tube.position.z = -len / 2 + 0.2;
      this.gun.add(tube);
      box(0.04, 0.12, 0.05, 0, -0.1, 0.05);
    } else {
      box(0.07, 0.09, len, 0, 0, -len / 2 + 0.1, accent); // receiver
      box(0.03, 0.03, len * 0.45, 0, 0.01, -len - 0.05 + len * 0.22); // barrel
      box(0.05, 0.13, 0.05, 0, -0.1, 0.02); // grip
      if (w.cls !== "pistol") {
        box(0.05, w.cls === "lmg" ? 0.16 : 0.14, 0.07, 0, -0.11, -0.12, dark); // mag
        box(0.06, 0.08, 0.2, 0, -0.02, 0.22, w.cls === "shotgun" || w.cls === "dmr" ? wood : dark); // stock
      }
      if (w.cls === "sniper" || w.cls === "dmr") {
        const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 10), dark);
        scope.rotation.x = Math.PI / 2;
        scope.position.set(0, 0.08, -0.1);
        this.gun.add(scope);
      } else if (w.cls !== "pistol" && w.cls !== "shotgun") {
        box(0.04, 0.04, 0.06, 0, 0.07, -0.05); // red dot
      }
    }
    this.flash.position.set(0, 0.01, -len - 0.05);
    this.gun.add(this.flash);
    this.flash.visible = false;
  }

  fire() {
    this.kickZ = 0.06;
    this.kickRot = 0.08;
    this.flashT = 0.05;
  }
  meleeSwing() { this.swing = 0.3; }

  update(dt: number, ads: number, bob: number, speed: number, reloading: boolean, sprinting: boolean, swapT: number) {
    this.kickZ *= Math.exp(-dt * 18);
    this.kickRot *= Math.exp(-dt * 14);
    this.flashT -= dt;
    this.swing = Math.max(0, this.swing - dt);
    this.flash.visible = this.flashT > 0;
    this.flash.scale.setScalar(0.8 + Math.random() * 0.8);
    this.flashLight.intensity = this.flashT > 0 ? 3 : 0;
    const hip = new THREE.Vector3(0.17, -0.17, -0.12);
    const aim = new THREE.Vector3(0, -0.068, -0.06);
    const p = hip.lerp(aim, ads);
    const bobAmt = (1 - ads * 0.9) * Math.min(speed / 7, 1.3);
    p.x += Math.sin(bob) * 0.012 * bobAmt;
    p.y += Math.abs(Math.cos(bob)) * 0.012 * bobAmt;
    p.z += this.kickZ;
    if (reloading) p.y -= 0.12;
    if (swapT > 0) p.y -= swapT * 1.2;
    this.root.position.copy(p);
    this.root.rotation.set(this.kickRot + (sprinting ? -0.35 : 0) + (reloading ? 0.4 : 0), sprinting ? 0.5 : 0, sprinting ? 0.25 : 0);
    if (this.swing > 0) {
      const t = 1 - this.swing / 0.3;
      this.root.rotation.y = Math.sin(t * Math.PI) * -1.2;
      this.root.position.x -= Math.sin(t * Math.PI) * 0.2;
    }
  }
}
