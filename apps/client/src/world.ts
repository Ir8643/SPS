import * as THREE from "three";
import { PLAYER, propScale, weapon, type GameMap, type WeaponClass, type WeaponId } from "@sps/shared";
import { assetsReady, characterModel, propModel } from "./assets.ts";

/** Procedural checker texture so surfaces read at speed without image downloads. */
function gridTexture(base: number, line: number, size = 64): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = `#${base.toString(16).padStart(6, "0")}`;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = `#${line.toString(16).padStart(6, "0")}`;
  g.lineWidth = 2;
  g.strokeRect(1, 1, size - 2, size - 2);
  g.globalAlpha = 0.08;
  for (let i = 0; i < 40; i++) {
    g.fillStyle = Math.random() < 0.5 ? "#000" : "#fff";
    g.fillRect(Math.random() * size, Math.random() * size, 3, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const shade = (c: number, k: number) => {
  const r = Math.min(255, ((c >> 16) & 255) * k), g = Math.min(255, ((c >> 8) & 255) * k), b = Math.min(255, (c & 255) * k);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
};

export function buildMap(map: GameMap, snow = false): THREE.Group {
  const group = new THREE.Group();
  // Snow: the ground turns white-grey, keeping a hint of the map's own colour.
  const base = snow ? new THREE.Color(map.ground).lerp(new THREE.Color(0xe6ecf2), 0.78).getHex() : map.ground;
  const groundTex = gridTexture(base, shade(base, 0.9), 128);
  groundTex.repeat.set(map.half, map.half);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(map.half * 2 + 20, map.half * 2 + 20),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  const texCache = new Map<number, THREE.CanvasTexture>();
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  for (const b of map.boxes) {
    if (b.kind === "prop") continue;
    const w = b.max.x - b.min.x, h = b.max.y - b.min.y, d = b.max.z - b.min.z;
    const color = b.color ?? 0x888888;
    let tex = texCache.get(color);
    if (!tex) { tex = gridTexture(color, shade(color, 0.75)); texCache.set(color, tex); }
    const geo = new THREE.BoxGeometry(w, h, d);
    // Scale UVs so texture density is 1 tile per meter on every face.
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const normal = geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(normal.getX(i)), ny = Math.abs(normal.getY(i));
      const [su, sv] = nx > 0.5 ? [d, h] : ny > 0.5 ? [w, d] : [w, h];
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    const mkey = `${color}|${b.kind}`;
    let mat = matCache.get(mkey);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ map: tex, roughness: b.kind === "container" ? 0.6 : 0.9, metalness: b.kind === "container" ? 0.3 : 0 }); matCache.set(mkey, mat); }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** The premade models placed in a map. Call once the model packs have loaded. */
export function buildProps(map: GameMap): THREE.Group {
  const group = new THREE.Group();
  for (const [i, p] of (map.props ?? []).entries()) {
    const model = propModel(p.id);
    if (!model) continue;
    model.userData.prop = i;
    if (/ExplodingBarrel|GasTank/.test(p.id)) model.userData.dynamic = true;
    model.position.set(p.x, p.y ?? 0, p.z);
    model.rotation.y = ((p.rot ?? 0) * Math.PI) / 2;
    model.scale.setScalar(propScale(p));
    group.add(model);
  }
  return group;
}


export const TEAM_COLORS = [0x3b82f6, 0xef4444];
export const FFA_ENEMY = 0xf59e0b;

/** Which of the character's built-in guns to show for each weapon class. */
const HELD_GUN: Record<WeaponClass, string> = {
  ar: "AK", smg: "SMG", lmg: "ShortCannon", dmr: "Sniper_2", sniper: "Sniper", shotgun: "Shotgun",
  pistol: "Pistol", launcher: "RocketLauncher", melee: "Knife_1",
};
const ALL_GUNS = ["AK", "GrenadeLauncher", "Knife_1", "Knife_2", "Pistol", "Revolver", "Revolver_Small", "RocketLauncher", "ShortCannon", "Shotgun", "Shovel", "SMG", "Sniper", "Sniper_2"];

/** Model height in its own units, used to scale it to the player's height. */
const MODEL_HEIGHT = 2.2;

export interface AvatarPose {
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  crouch: boolean; slide: boolean; alive: boolean;
  weapon: WeaponId;
  /** Hanging from a zipline. */
  zip?: boolean;
}

/**
 * A remote player. Uses the animated CC0 character when it has loaded, and a capsule otherwise.
 * Friendly players are the green soldier, enemies the red one.
 */
export class Avatar {
  root = new THREE.Group();
  /** Leans and tilts under root, which only carries position and facing. */
  private body = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private guns = new Map<string, THREE.Object3D>();
  private torso: THREE.Object3D | null = null;
  private fallback: THREE.Mesh | null = null;
  private last = new THREE.Vector3();
  private speed = 0;
  private vy = 0;
  private lateral = 0;
  private forward = 0;
  private lean = 0;
  private pitchLean = 0;
  private deadFor = 0;
  private heldGun = "";
  private sinceShot = 9;
  private kick = 0;
  private airborne = false;
  private landT = 0;
  private overlays: THREE.AnimationAction[] = [];

  constructor(readonly kind: "soldier" | "enemy", color: number) {
    this.root.add(this.body);
    const model = characterModel(kind);
    if (model) {
      const s = PLAYER.height / MODEL_HEIGHT;
      model.scene.scale.setScalar(s);
      // The model faces +Z; players look down -Z at yaw 0.
      model.scene.rotation.y = Math.PI;
      this.body.add(model.scene);
      this.mixer = new THREE.AnimationMixer(model.scene);
      for (const clip of model.clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
      for (const once of ["Death", "HitReact", "Jump_Land", "Punch", "Wave", "Yes"]) {
        const a = this.actions.get(once);
        if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = once === "Death"; }
      }
      model.scene.traverse((o) => {
        if (ALL_GUNS.includes(o.name)) this.guns.set(o.name, o);
        if (o.name === "Torso" && (o as THREE.Bone).isBone) this.torso = o;
      });
      this.play("Idle_Shoot");
    } else {
      this.fallback = new THREE.Mesh(new THREE.CapsuleGeometry(PLAYER.radius, 1, 4, 10), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
      this.fallback.position.y = 0.9;
      this.fallback.castShadow = true;
      this.body.add(this.fallback);
    }
  }

  private play(name: string, fade = 0.2) {
    const next = this.actions.get(name);
    if (!next || next === this.current) return;
    next.reset().play();
    if (this.current) next.crossFadeFrom(this.current, fade, false);
    this.current = next;
  }

  /** Blend a one-shot clip over the current one at partial weight, so it reads as a flinch, not a new pose. */
  private overlay(name: string, weight: number, speed = 1) {
    const a = this.actions.get(name);
    if (!a || a === this.current) return;
    a.reset();
    a.setEffectiveWeight(weight);
    a.timeScale = speed;
    a.play();
    a.fadeOut(Math.max(0.2, a.getClip().duration / speed - 0.05));
    if (!this.overlays.includes(a)) this.overlays.push(a);
  }

  /** Remote player fired: upper body kicks back, and they switch to the shooting run. */
  fire() { this.sinceShot = 0; this.kick = Math.min(1, this.kick + 0.6); }
  /** Took a hit. */
  flinch() { this.overlay("HitReact", 0.45, 1.6); }
  /** Swung the knife or threw something. */
  swing() { this.overlay("Punch", 0.7, 1.4); }
  /** Menu flourish. */
  emote(name: "Wave" | "Yes") { this.overlay(name, 1); }

  private holdGun(cls: WeaponClass) {
    const name = HELD_GUN[cls];
    if (name === this.heldGun) return;
    this.heldGun = name;
    for (const [n, o] of this.guns) o.visible = n === name;
  }

  update(dt: number, p: AvatarPose) {
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    if (dt > 0) {
      const dx = p.x - this.last.x, dz = p.z - this.last.z, dy = p.y - this.last.y;
      const k = Math.min(1, dt * 10);
      this.speed += (Math.hypot(dx, dz) / dt - this.speed) * k;
      this.vy += (dy / dt - this.vy) * k;
      // Movement relative to facing: forward is -Z at yaw 0.
      const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      const right = (dx * c - dz * sn) / dt, fwd = (-dx * sn - dz * c) / dt;
      if (Math.hypot(dx, dz) < 3) { this.lateral += (right - this.lateral) * k; this.forward += (fwd - this.forward) * k; }
    }
    this.last.set(p.x, p.y, p.z);
    this.sinceShot += dt;
    this.kick *= Math.exp(-dt * 10);

    if (!p.alive) {
      this.deadFor += dt;
      this.root.visible = this.deadFor < 2.5 && this.mixer !== null;
      this.play("Death", 0.1);
      this.lean *= Math.exp(-dt * 6);
    } else {
      this.deadFor = 0;
      this.root.visible = true;
      const air = Math.abs(this.vy) > 1.5;
      if (this.airborne && !air) { this.landT = 0.25; this.overlay("Jump_Land", 0.5, 1.5); }
      this.airborne = air;
      this.landT = Math.max(0, this.landT - dt);
      const shooting = this.sinceShot < 0.6;
      if (p.zip) this.play("Wave", 0.15);
      else if (p.slide || p.crouch) this.play("Duck");
      else if (air) this.play("Jump_Idle", 0.12);
      else if (this.speed > 5.5) this.play(shooting || !this.actions.has("Run_Gun") ? "Run_Shoot" : "Run_Gun");
      else if (this.speed > 0.6) this.play("Walk_Shoot");
      else this.play("Idle_Shoot", 0.3);
      // Lean into strafes and sprints, tip back into slides.
      const leanTarget = Math.max(-0.18, Math.min(0.18, -this.lateral * 0.025));
      this.lean += (leanTarget - this.lean) * Math.min(1, dt * 8);
      const pitchTarget = p.slide ? -0.22 : Math.max(-0.08, Math.min(0.1, this.forward * 0.012));
      this.pitchLean += (pitchTarget - this.pitchLean) * Math.min(1, dt * 8);
    }
    this.body.rotation.set(-this.pitchLean, 0, this.lean);
    this.body.position.y = -this.landT * 0.25;
    this.holdGun(weapon(p.weapon).cls);
    if (this.current) {
      const n = this.current.getClip().name;
      this.current.timeScale = n === "Run_Shoot" || n === "Run_Gun" ? Math.max(0.8, this.speed / 7) : n === "Walk_Shoot" ? Math.max(0.7, this.speed / 3.5) : 1;
    }
    this.mixer?.update(dt);
    // Lean the upper body with the aim so you can see where someone is looking, plus a kick when they fire.
    if (this.torso && p.alive) this.torso.rotateX(-p.pitch * 0.8 - this.kick * 0.12);
    if (this.fallback) this.fallback.scale.y = p.crouch || p.slide ? 0.65 : 1;
  }

  /** True while showing the capsule stand-in that should be swapped once models load. */
  get stale() { return this.fallback !== null && assetsReady(); }

  dispose() {
    this.mixer?.stopAllAction();
  }
}
