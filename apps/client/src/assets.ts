import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import type { PropId } from "@sps/shared";

/** Model packs built by scripts/assets/build-assets.mjs from free CC0 kits (see CREDITS.md). */
const PACKS = ["props", "city", "guns", "soldier", "enemy"] as const;
type Pack = (typeof PACKS)[number];

const loaded: Partial<Record<Pack, GLTF>> = {};
let promise: Promise<void> | null = null;

/** Start (or join) loading every pack. Resolves even if a pack fails, so the game falls back to simple shapes. */
export function loadAssets(): Promise<void> {
  if (promise) return promise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  promise = Promise.all(
    PACKS.map(async (p) => {
      try {
        const gltf = await loader.loadAsync(`/models/${p}.glb`);
        gltf.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        loaded[p] = gltf;
      } catch (err) {
        console.warn(`model pack ${p} failed to load`, err);
      }
    }),
  ).then(() => undefined);
  return promise;
}

export const assetsReady = () => PACKS.every((p) => loaded[p]);

function packNode(pack: Pack, name: string): THREE.Object3D | null {
  const scene = loaded[pack]?.scene;
  return scene?.children.find((c) => c.name === `${pack}__${name}`) ?? null;
}

/** A fresh copy of a placed map model, or null if its pack is missing. */
export function propModel(id: PropId): THREE.Object3D | null {
  const [pack, name] = id.split(":") as [Pack, string];
  const node = packNode(pack, name);
  if (!node) return null;
  const copy = node.clone(true);
  copy.position.set(0, 0, 0);
  return copy;
}

export type GunModelName = "AK" | "SMG" | "Shotgun" | "Sniper" | "Sniper_2" | "ShortCannon" | "Pistol" | "Revolver" | "RocketLauncher" | "GrenadeLauncher" | "Knife_1";

/** A gun model with its barrel pointing down -Z, or null. */
export function gunModel(name: GunModelName): THREE.Object3D | null {
  const node = packNode("guns", name);
  if (!node) return null;
  const copy = node.clone(true);
  copy.position.set(0, 0, 0);
  const holder = new THREE.Group();
  // The kit's guns point down -X.
  copy.rotation.y = -Math.PI / 2;
  holder.add(copy);
  return holder;
}

export interface CharacterModel {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

/** A skinned, animatable copy of a character, or null. */
export function characterModel(kind: "soldier" | "enemy"): CharacterModel | null {
  const gltf = loaded[kind];
  if (!gltf) return null;
  return { scene: cloneSkinned(gltf.scene), clips: gltf.animations };
}
