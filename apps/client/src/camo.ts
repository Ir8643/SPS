import * as THREE from "three";
import type { Career } from "./profile.ts";

/** Gun finishes, earned per weapon with kills. Patterns are computed in the shader, no textures. */
export interface CamoDef {
  id: string;
  name: string;
  /** Kills needed with that weapon, or a career rule. */
  kills: number;
  rule?: (c: Career) => boolean;
  how?: string;
  a: number;
  b: number;
  /** 0 flat tint, 1 stripes, 2 blotches, 3 digital, 4 metallic, 5 glowing lines. */
  pattern: number;
  metal?: number;
  rough?: number;
  glow?: number;
}

export const CAMOS: CamoDef[] = [
  { id: "factory", name: "Factory", kills: 0, a: 0, b: 0, pattern: -1 },
  { id: "olive", name: "Olive Drab", kills: 10, a: 0x4b5a32, b: 0x2e3820, pattern: 2 },
  { id: "dune", name: "Dune", kills: 25, a: 0xc8a96e, b: 0x8c6d3f, pattern: 2 },
  { id: "arctic", name: "Arctic", kills: 40, a: 0xe9eef2, b: 0x9aa8b5, pattern: 2 },
  { id: "tiger", name: "Tigerline", kills: 60, a: 0xd8792a, b: 0x1b1b1b, pattern: 1 },
  { id: "pixel", name: "Pixel Night", kills: 90, a: 0x1e2a44, b: 0x5d76a6, pattern: 3 },
  { id: "gold", name: "Gilded", kills: 150, a: 0xf5c542, b: 0xb8860b, pattern: 4, metal: 0.45, rough: 0.3 },
  { id: "ember", name: "Ember Core", kills: 0, rule: (c) => c.kills >= 300, how: "300 career kills", a: 0x1a1210, b: 0xff6a1a, pattern: 5, glow: 1 },
  { id: "tide", name: "Neon Tide", kills: 0, rule: (c) => c.wins >= 15, how: "Win 15 matches", a: 0x0b1d2a, b: 0x2ee6d6, pattern: 5, glow: 1 },
];

export const camoDef = (id: string | undefined) => CAMOS.find((c) => c.id === id) ?? CAMOS[0]!;

export function camoUnlocked(c: Career, weaponId: string, def: CamoDef): boolean {
  if (def.rule) return def.rule(c);
  return (c.byWeapon[weaponId] ?? 0) >= def.kills;
}

export const camoHow = (def: CamoDef) => def.how ?? (def.kills ? `${def.kills} kills with this gun` : "Default");

/** CSS swatch for menus. */
export function camoSwatch(def: CamoDef): string {
  if (def.pattern < 0) return "linear-gradient(135deg,#3a3f46,#1d2024)";
  const a = `#${def.a.toString(16).padStart(6, "0")}`, b = `#${def.b.toString(16).padStart(6, "0")}`;
  switch (def.pattern) {
    case 1: return `repeating-linear-gradient(115deg,${a} 0 7px,${b} 7px 11px)`;
    case 3: return `conic-gradient(${a} 25%,${b} 0 50%,${a} 0 75%,${b} 0) 0 0/10px 10px`;
    case 4: return `linear-gradient(135deg,${a},${b} 60%,${a})`;
    case 5: return `repeating-linear-gradient(90deg,${a} 0 6px,${b} 6px 8px)`;
    default: return `radial-gradient(circle at 30% 30%,${b} 0 30%,transparent 32%),radial-gradient(circle at 75% 70%,${b} 0 25%,transparent 27%),${a}`;
  }
}

const time = { value: 0 };
export const tickCamo = (dt: number) => { time.value += dt; };

/** Apply a finish to every mesh under `root`. `scale` sets the pattern size in model units. */
export function applyCamo(root: THREE.Object3D, id: string | undefined, scale: number) {
  const def = camoDef(id);
  if (def.pattern < 0) return;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    // Leave optics, glass and reticles alone.
    if (mesh.userData.noCamo) return;
    const mat = mesh.material.clone();
    if (def.metal !== undefined) mat.metalness = def.metal;
    if (def.rough !== undefined) mat.roughness = def.rough;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.camoA = { value: new THREE.Color(def.a) };
      sh.uniforms.camoB = { value: new THREE.Color(def.b) };
      sh.uniforms.camoScale = { value: scale };
      sh.uniforms.camoTime = time;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCamo;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCamo = position;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec3 vCamo; uniform vec3 camoA; uniform vec3 camoB; uniform float camoScale; uniform float camoTime;
          float chash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
          float cnoise(vec3 p) {
            vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(chash(i), chash(i + vec3(1,0,0)), f.x), mix(chash(i + vec3(0,1,0)), chash(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(chash(i + vec3(0,0,1)), chash(i + vec3(1,0,1)), f.x), mix(chash(i + vec3(0,1,1)), chash(i + vec3(1,1,1)), f.x), f.y), f.z);
          }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          {
            vec3 q = vCamo * camoScale;
            float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            float t = 0.0;
            ${def.pattern === 0 ? "t = 0.0;" : ""}
            ${def.pattern === 1 ? "t = step(0.62, fract(q.z * 1.3 + q.y * 0.6 + cnoise(q * 1.5) * 0.8));" : ""}
            ${def.pattern === 2 ? "t = step(0.55, cnoise(q * 1.2) * 0.65 + cnoise(q * 3.1) * 0.35);" : ""}
            ${def.pattern === 3 ? "t = step(0.5, chash(floor(q * 4.0)));" : ""}
            ${def.pattern === 4 ? "t = cnoise(q * 2.0) * 0.6;" : ""}
            ${def.pattern === 5 ? "t = smoothstep(0.92, 1.0, fract(q.z * 1.5 - camoTime * 0.6)) + smoothstep(0.95, 1.0, fract(q.y * 3.0));" : ""}
            vec3 base = mix(camoA, camoB, clamp(t, 0.0, 1.0));
            diffuseColor.rgb = base * (0.55 + 0.6 * luma) * ${def.pattern === 4 ? "1.35" : "1.0"};
          }`);
      if (def.glow) {
        sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          {
            vec3 q2 = vCamo * camoScale;
            float g = smoothstep(0.92, 1.0, fract(q2.z * 1.5 - camoTime * 0.6)) + smoothstep(0.95, 1.0, fract(q2.y * 3.0));
            totalEmissiveRadiance += camoB * g * 1.6;
          }`);
      }
    };
    mat.customProgramCacheKey = () => `camo-${def.id}`;
    mesh.material = mat;
  });
}
