import * as THREE from "three";
import { PLAYER, type GameMap } from "@sps/shared";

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

/** A simple readable soldier: body, head, and a gun stub. */
export class Avatar {
  root = new THREE.Group();
  body: THREE.Mesh;
  head: THREE.Mesh;
  gun: THREE.Mesh;
  private bodyMat: THREE.MeshStandardMaterial;
  constructor(color: number) {
    this.bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    this.body = new THREE.Mesh(new THREE.CapsuleGeometry(PLAYER.radius, 1, 4, 10), this.bodyMat);
    this.body.castShadow = true;
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), new THREE.MeshStandardMaterial({ color: 0xe0c3a0, roughness: 0.8 }));
    this.head.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2, metalness: 0.5 }));
    visor.position.set(0, 0.03, -0.16);
    this.head.add(visor);
    this.gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.7), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    this.gun.castShadow = true;
    this.root.add(this.body, this.head, this.gun);
  }
  setColor(c: number) { this.bodyMat.color.setHex(c); }
  pose(x: number, y: number, z: number, yaw: number, pitch: number, height: number, sliding: boolean) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    const bodyLen = height - 0.45;
    this.body.scale.set(1, Math.max(0.4, bodyLen / 1.7), 1);
    this.body.position.y = (bodyLen + PLAYER.radius * 2) / 2 * 0.98;
    this.body.rotation.x = sliding ? -0.5 : 0;
    this.head.position.set(0, height - 0.17, sliding ? 0.25 : 0);
    this.gun.position.set(0.25, height - 0.45, -0.35);
    this.gun.rotation.x = pitch;
  }
}
