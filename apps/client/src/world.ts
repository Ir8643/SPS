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

export function buildMap(map: GameMap): THREE.Group {
  const group = new THREE.Group();
  const groundTex = gridTexture(map.ground, shade(map.ground, 0.8), 128);
  groundTex.repeat.set(map.half, map.half);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(map.half * 2 + 20, map.half * 2 + 20),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  const texCache = new Map<number, THREE.CanvasTexture>();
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
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: b.kind === "container" ? 0.6 : 0.9, metalness: b.kind === "container" ? 0.3 : 0 });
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
    model.position.set(p.x, p.y ?? 0, p.z);
    model.rotation.y = ((p.rot ?? 0) * Math.PI) / 2;
    model.scale.setScalar(propScale(p));
    group.add(model);
  }
  return group;
}

export function addLights(scene: THREE.Scene, map: GameMap): THREE.DirectionalLight {
  scene.background = new THREE.Color(map.sky);
  scene.fog = new THREE.Fog(map.sky, 40, map.half * 4);
  const dark = map.id === "terminal";
  scene.add(new THREE.HemisphereLight(dark ? 0xc0c8d8 : 0xffffff, 0x404040, dark ? 1.6 : 1.4));
  const sun = new THREE.DirectionalLight(dark ? 0xffe8c0 : 0xfff3e0, dark ? 1.4 : 2.4);
  sun.position.set(20, 40, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = map.half + 4;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 120 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  return sun;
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
}

/**
 * A remote player. Uses the animated CC0 character when it has loaded, and a capsule otherwise.
 * Friendly players are the green soldier, enemies the red one.
 */
export class Avatar {
  root = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private guns = new Map<string, THREE.Object3D>();
  private torso: THREE.Object3D | null = null;
  private fallback: THREE.Mesh | null = null;
  private last = new THREE.Vector3();
  private speed = 0;
  private vy = 0;
  private deadFor = 0;
  private heldGun = "";

  constructor(readonly kind: "soldier" | "enemy", color: number) {
    const model = characterModel(kind);
    if (model) {
      const s = PLAYER.height / MODEL_HEIGHT;
      model.scene.scale.setScalar(s);
      // The model faces +Z; players look down -Z at yaw 0.
      model.scene.rotation.y = Math.PI;
      this.root.add(model.scene);
      this.mixer = new THREE.AnimationMixer(model.scene);
      for (const clip of model.clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
      const death = this.actions.get("Death");
      if (death) { death.setLoop(THREE.LoopOnce, 1); death.clampWhenFinished = true; }
      model.scene.traverse((o) => {
        if (ALL_GUNS.includes(o.name)) this.guns.set(o.name, o);
        if (o.name === "Torso" && (o as THREE.Bone).isBone) this.torso = o;
      });
      this.play("Idle_Shoot");
    } else {
      this.fallback = new THREE.Mesh(new THREE.CapsuleGeometry(PLAYER.radius, 1, 4, 10), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
      this.fallback.position.y = 0.9;
      this.fallback.castShadow = true;
      this.root.add(this.fallback);
    }
  }

  private play(name: string, fade = 0.15) {
    const next = this.actions.get(name);
    if (!next || next === this.current) return;
    next.reset().play();
    if (this.current) next.crossFadeFrom(this.current, fade, false);
    this.current = next;
  }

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
    }
    this.last.set(p.x, p.y, p.z);

    if (!p.alive) {
      this.deadFor += dt;
      this.root.visible = this.deadFor < 2.5 && this.mixer !== null;
      this.play("Death", 0.1);
    } else {
      this.deadFor = 0;
      this.root.visible = true;
      if (p.slide || p.crouch) this.play("Duck");
      else if (Math.abs(this.vy) > 1.5) this.play("Jump_Idle");
      else if (this.speed > 5.5) this.play("Run_Shoot");
      else if (this.speed > 0.6) this.play("Walk_Shoot");
      else this.play("Idle_Shoot");
    }
    this.holdGun(weapon(p.weapon).cls);
    if (this.current) this.current.timeScale = this.current.getClip().name === "Run_Shoot" ? Math.max(0.8, this.speed / 7) : 1;
    this.mixer?.update(dt);
    // Lean the upper body with the aim so you can see where someone is looking.
    if (this.torso && p.alive) this.torso.rotateX(-p.pitch * 0.8);
    if (this.fallback) this.fallback.scale.y = p.crouch || p.slide ? 0.65 : 1;
  }

  /** True while showing the capsule stand-in that should be swapped once models load. */
  get stale() { return this.fallback !== null && assetsReady(); }

  dispose() {
    this.mixer?.stopAllAction();
  }
}
