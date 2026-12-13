import type { TimeOfDay } from "@sps/shared";
import * as THREE from "three";
import type { GameMap, MapId } from "@sps/shared";
import { mergeStatic } from "./merge.ts";

/** Per-map mood: sky gradient, sun, fog, a skyline past the walls, and drifting particles. */
export interface Atmo {
  top: number;
  horizon: number;
  sun: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemi: number;
  fogNear: number;
  skyline: "city" | "hills" | "industrial";
  particles: "dust" | "embers" | "motes" | "snow" | null;
  ambience: "wind" | "city" | "hum" | "rain";
}

export const ATMO: Record<MapId, Atmo> = {
  yard: { top: 0x4f86d1, horizon: 0xd4e6f5, sun: 0xfff1d6, sunIntensity: 2.4, sunDir: [20, 40, 12], hemi: 1.4, fogNear: 45, skyline: "industrial", particles: "motes", ambience: "wind" },
  terminal: { top: 0x0d1630, horizon: 0x48506a, sun: 0xa9bcff, sunIntensity: 1.1, sunDir: [-18, 36, 20], hemi: 1.5, fogNear: 30, skyline: "industrial", particles: "motes", ambience: "hum" },
  ridge: { top: 0x37528f, horizon: 0xf2a56c, sun: 0xffb27a, sunIntensity: 2.3, sunDir: [40, 16, -14], hemi: 1.25, fogNear: 40, skyline: "hills", particles: "motes", ambience: "wind" },
  outpost: { top: 0x8299a8, horizon: 0xddd5c3, sun: 0xfff0d8, sunIntensity: 1.9, sunDir: [-14, 38, -22], hemi: 1.5, fogNear: 30, skyline: "hills", particles: "dust", ambience: "wind" },
  downtown: { top: 0x5e9ce6, horizon: 0xe5edf5, sun: 0xfff4e0, sunIntensity: 2.4, sunDir: [24, 42, 16], hemi: 1.4, fogNear: 45, skyline: "city", particles: null, ambience: "city" },
  foundry: { top: 0x1f1a2e, horizon: 0xc0603a, sun: 0xffa060, sunIntensity: 1.9, sunDir: [-26, 20, -16], hemi: 1.6, fogNear: 28, skyline: "industrial", particles: "embers", ambience: "hum" },
  rooftops: { top: 0x3d5a8f, horizon: 0xf2c49b, sun: 0xffd2a0, sunIntensity: 2.1, sunDir: [-30, 26, 10], hemi: 1.45, fogNear: 40, skyline: "city", particles: "motes", ambience: "city" },
  reactor: { top: 0x0b1a26, horizon: 0x3f6f78, sun: 0xb8e6ff, sunIntensity: 1.4, sunDir: [22, 34, -18], hemi: 1.55, fogNear: 30, skyline: "industrial", particles: "motes", ambience: "hum" },
  depot: { top: 0x55688c, horizon: 0xe9c79c, sun: 0xffcf9e, sunIntensity: 2.1, sunDir: [-28, 24, -18], hemi: 1.4, fogNear: 38, skyline: "industrial", particles: "dust", ambience: "wind" },
  highwire: { top: 0x4a78b5, horizon: 0xd9e6f0, sun: 0xfff1d6, sunIntensity: 2.3, sunDir: [24, 30, -16], hemi: 1.4, fogNear: 45, skyline: "city", particles: "motes", ambience: "wind" },
  scrapyard: { top: 0x74859e, horizon: 0xf0c78e, sun: 0xffc58a, sunIntensity: 2.2, sunDir: [-30, 22, 18], hemi: 1.3, fogNear: 32, skyline: "hills", particles: "embers", ambience: "wind" },
};

/** Big inverted sphere with a vertical gradient and a soft sun glow. */
function skyDome(a: Atmo, stars = 0): THREE.Mesh {
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(a.top) },
      horizon: { value: new THREE.Color(a.horizon) },
      sun: { value: new THREE.Color(a.sun) },
      sunDir: { value: new THREE.Vector3(...a.sunDir).normalize() },
      stars: { value: stars },
    },
    vertexShader: "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sun; uniform vec3 sunDir; uniform float stars; varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        float h = max(vDir.y, 0.0);
        vec3 c = mix(horizon, top, pow(h, 0.55));
        if (vDir.y < 0.0) c = horizon * 0.92;
        float s = max(dot(vDir, sunDir), 0.0);
        c += sun * (pow(s, 600.0) * 1.2 + pow(s, 12.0) * 0.25);
        if (stars > 0.0 && vDir.y > 0.05) {
          vec3 cell = floor(vDir * 160.0);
          float n = hash(cell);
          c += vec3(step(0.992, n) * stars * smoothstep(0.05, 0.3, vDir.y) * (0.5 + 0.5 * hash(cell + 7.0)));
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Silhouettes beyond the arena walls, so the map does not end in a void. */
/** A tiling grid of windows, some lit, painted once: buildings glow after dark without any lights. */
function windowTexture(lit: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#000";
  x.fillRect(0, 0, 64, 64);
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    if (rnd() > lit) continue;
    const warm = rnd();
    x.fillStyle = warm < 0.7 ? "#ffd38a" : warm < 0.9 ? "#fff2d0" : "#9fd0ff";
    x.globalAlpha = 0.55 + rnd() * 0.45;
    x.fillRect(col * 8 + 2, row * 8 + 2, 4, 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** Scale a box's UVs to its size, so window grids keep a steady spacing on every building. */
function sizeUVs(geo: THREE.BufferGeometry, w: number, h: number): void {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 6.5, uv.getY(i) * h / 9);
}

function skyline(map: GameMap, a: Atmo, detail: number, tod: TimeOfDay = "default"): THREE.Group {
  const g = new THREE.Group();
  const col = new THREE.Color(a.horizon).lerp(new THREE.Color(a.top), 0.35).multiplyScalar(0.62);
  const dark = tod !== "default";
  const mat = new THREE.MeshLambertMaterial({ color: col });
  if (dark) {
    mat.emissiveMap = windowTexture(tod === "night" ? 0.42 : 0.22);
    mat.emissive = new THREE.Color(0xffffff);
    mat.emissiveIntensity = tod === "night" ? 1.1 : 0.6;
  }
  const stackMat = new THREE.MeshLambertMaterial({ color: col });
  // Hills read as distant ranges: flat-shaded and close to the horizon colour.
  const hillMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(a.horizon).lerp(new THREE.Color(a.top), 0.4).multiplyScalar(0.72) });
  let seed = map.id.length * 977;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const r0 = map.half + 14;
  const count = Math.round((a.skyline === "hills" ? 40 : 56) * Math.max(0.5, detail));
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + rnd() * 0.08;
    const r = r0 + (a.skyline === "hills" ? 25 : 0) + rnd() * 30;
    let mesh: THREE.Mesh;
    if (a.skyline === "hills") {
      const h = 7 + rnd() * 16, w = 22 + rnd() * 22;
      mesh = new THREE.Mesh(new THREE.ConeGeometry(w, h, 5 + Math.floor(rnd() * 3)), hillMat);
      mesh.position.y = h / 2 - 1.5;
    } else {
      const tall = a.skyline === "city" ? 14 + rnd() * 46 : 6 + rnd() * 14;
      const w = 5 + rnd() * 9;
      const box = new THREE.BoxGeometry(w, tall, w * (0.6 + rnd() * 0.8));
      if (dark) sizeUVs(box, w, tall);
      mesh = new THREE.Mesh(box, mat);
      mesh.position.y = tall / 2;
      if (a.skyline === "industrial" && rnd() < 0.25) {
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, tall + 14, 8), stackMat);
        stack.position.set(w * 0.25, (tall + 14) / 2 - tall / 2, 0);
        mesh.add(stack);
      }
    }
    mesh.position.x = Math.sin(ang) * r;
    mesh.position.z = Math.cos(ang) * r;
    mesh.rotation.y = rnd() * Math.PI;
    g.add(mesh);
    // Red warning beacons on the tallest towers at night: emissive dots, no lights.
    if (tod === "night" && a.skyline !== "hills" && mesh.geometry.type === "BoxGeometry") {
      const top = (mesh.geometry as THREE.BoxGeometry).parameters.height;
      if (top > 30) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 4), beaconMat);
        b.position.y = top / 2 + 0.6;
        mesh.add(b);
      }
    }
  }
  return g;
}

const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3a2a, fog: false });

/** Drifting dust, embers or light motes around the camera. */
export class Particles {
  readonly points: THREE.Points;
  private vel: Float32Array;
  private readonly n: number;
  constructor(private readonly kind: NonNullable<Atmo["particles"]>, private readonly half: number, detail = 1) {
    this.n = Math.round((kind === "embers" ? 260 : kind === "snow" ? 1400 : 420) * detail);
    const pos = new Float32Array(this.n * 3);
    this.vel = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * half;
      pos[i * 3 + 1] = Math.random() * 10;
      pos[i * 3 + 2] = (Math.random() * 2 - 1) * half;
      this.vel[i * 3] = (Math.random() - 0.3) * 0.6;
      this.vel[i * 3 + 1] = kind === "embers" ? 0.4 + Math.random() * 0.8 : kind === "snow" ? -(0.7 + Math.random() * 0.7) : (Math.random() - 0.5) * 0.15;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const color = kind === "embers" ? 0xffa040 : kind === "dust" ? 0xd8c8a8 : 0xffffff;
    const size = kind === "embers" ? 0.09 : kind === "snow" ? 0.07 : 0.05;
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      color, size, transparent: true, opacity: kind === "motes" ? 0.45 : kind === "snow" ? 0.85 : 0.7,
      depthWrite: false, blending: kind === "embers" ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points.frustumCulled = false;
  }
  update(dt: number) {
    const a = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const p = a.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      for (let k = 0; k < 3; k++) p[i * 3 + k]! += this.vel[i * 3 + k]! * dt;
      if (p[i * 3 + 1]! > 10 || p[i * 3 + 1]! < 0) { p[i * 3 + 1] = this.kind === "embers" ? 0 : this.kind === "snow" ? 10 : 5; }
      if (Math.abs(p[i * 3]!) > this.half) p[i * 3] = -Math.sign(p[i * 3]!) * this.half;
      if (Math.abs(p[i * 3 + 2]!) > this.half) p[i * 3 + 2] = -Math.sign(p[i * 3 + 2]!) * this.half;
    }
    a.needsUpdate = true;
  }
}

/** Rain: short slanted streaks in a column around the camera. One draw call, no lights. */
export class Rain {
  readonly lines: THREE.LineSegments;
  private readonly n: number;
  private readonly speed: Float32Array;
  private static R = 10;
  private static H = 12;
  private static SLANT = 0.18;
  constructor(detail = 1) {
    this.n = Math.max(360, Math.round(900 * detail));
    const pos = new Float32Array(this.n * 6);
    this.speed = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.speed[i] = 16 + Math.random() * 6;
      this.place(pos, i, Math.random() * Rain.H);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xc4d0de, transparent: true, opacity: 0.5, depthWrite: false }));
    this.lines.frustumCulled = false;
  }
  private place(p: Float32Array, i: number, y: number) {
    const x = (Math.random() * 2 - 1) * Rain.R, z = (Math.random() * 2 - 1) * Rain.R;
    const len = 0.45 + Math.random() * 0.25;
    p.set([x, y, z, x - Rain.SLANT * len, y + len, z], i * 6);
  }
  /** Fall, and keep the column centred on the camera. */
  update(dt: number, cam: THREE.Vector3) {
    this.lines.position.set(cam.x, cam.y - Rain.H / 2, cam.z);
    const a = this.lines.geometry.attributes.position as THREE.BufferAttribute;
    const p = a.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      const dy = this.speed[i]! * dt, dx = dy * Rain.SLANT;
      p[i * 6]! += dx; p[i * 6 + 3]! += dx;
      p[i * 6 + 1]! -= dy; p[i * 6 + 4]! -= dy;
      if (p[i * 6 + 1]! < 0) this.place(p, i, Rain.H);
    }
    a.needsUpdate = true;
  }
}

/** Adds sky, fog, skyline and lights for a map; returns the sun and optional particles. */
/** Dusk and night versions of a map's look. Night stays bright enough to spot players. */
export function timeOfDay(base: Atmo, tod: TimeOfDay): Atmo {
  if (tod === "dusk") return { ...base, top: 0x2b2f5e, horizon: 0xf08a5a, sun: 0xffa36b, sunIntensity: base.sunIntensity * 0.8, sunDir: [base.sunDir[0] * 1.6, 12, base.sunDir[2] * 1.6], hemi: base.hemi * 0.95, fogNear: base.fogNear * 0.85 };
  if (tod === "storm") return { ...base, top: 0x343c4a, horizon: 0x6c7684, sun: 0xc8d2e0, sunIntensity: base.sunIntensity * 0.45, hemi: base.hemi * 1.05, fogNear: base.fogNear * 0.5, particles: null, ambience: "rain" };
  if (tod === "snow") return { ...base, top: 0x8d9bab, horizon: 0xdde4ec, sun: 0xf2f6ff, sunIntensity: base.sunIntensity * 0.7, hemi: base.hemi * 1.15, fogNear: base.fogNear * 0.55, particles: "snow", ambience: "wind" };
  if (tod === "night") return { ...base, top: 0x050814, horizon: 0x1c2640, sun: 0x9db4ff, sunIntensity: 0.7, sunDir: [base.sunDir[0], 34, base.sunDir[2]], hemi: Math.max(1.05, base.hemi * 0.8), fogNear: base.fogNear * 0.7, particles: base.particles === "embers" ? "embers" : "motes" };
  return base;
}

export function applyAtmosphere(scene: THREE.Scene, map: GameMap, q: { shadows: boolean; shadowSize: number; detail: number } = { shadows: true, shadowSize: 2048, detail: 1 }, tod: TimeOfDay = "default"): { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; particles: Particles | null; rain: Rain | null; ambience: Atmo["ambience"] } {
  const a = timeOfDay(ATMO[map.id], tod);
  scene.background = new THREE.Color(a.horizon);
  scene.fog = new THREE.Fog(a.horizon, a.fogNear, map.half * 4.5);
  scene.add(skyDome(a, tod === "night" ? 0.9 : tod === "dusk" ? 0.25 : 0));
  const sky = skyline(map, a, q.detail, tod);
  mergeStatic(sky);
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(new THREE.Color(a.top).lerp(new THREE.Color(0xffffff), 0.6), 0x40403a, a.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(a.sun, a.sunIntensity);
  sun.position.set(...a.sunDir);
  sun.castShadow = q.shadows;
  if (q.shadows) sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
  const s = map.half + 4;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 140 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  const particles = a.particles && (q.detail > 0.2 || a.particles === "snow") ? new Particles(a.particles, map.half, Math.max(q.detail, a.particles === "snow" ? 0.4 : 0)) : null;
  if (particles) scene.add(particles.points);
  const rain = tod === "storm" ? new Rain(q.detail) : null;
  if (rain) scene.add(rain.lines);
  return { sun, hemi, particles, rain, ambience: a.ambience };
}
