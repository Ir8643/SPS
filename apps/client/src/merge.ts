import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Copy a geometry with every kept attribute as plain floats, so quantized meshes can be transformed and merged. */
function floatCopy(src: THREE.BufferGeometry, keep: string[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of keep) {
    const a = src.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  else g.setIndex([...Array(g.getAttribute("position").count).keys()]);
  return g;
}

/**
 * Bake static meshes under `root` into one mesh per material: hundreds of draw calls become a handful,
 * which matters most on phones. Objects for which `skip` returns true (and their children) stay as they are.
 */
export function mergeStatic(root: THREE.Object3D, skip: (o: THREE.Object3D) => boolean = () => false): THREE.Group {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  const remove: THREE.Object3D[] = [];
  const visit = (o: THREE.Object3D) => {
    if (o !== root && skip(o)) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(mesh.material) && mesh.geometry.getAttribute("position")) {
      const geo = mesh.geometry;
      const keep = ["position", "normal", "uv", "color"].filter((n) => geo.getAttribute(n));
      const key = `${mesh.material.uuid}|${keep.join(",")}`;
      const copy = floatCopy(geo, keep);
      copy.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
      let b = buckets.get(key);
      if (!b) { b = { mat: mesh.material, geos: [], cast: mesh.castShadow, receive: mesh.receiveShadow }; buckets.set(key, b); }
      b.geos.push(copy);
      remove.push(mesh);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  const merged = new THREE.Group();
  merged.name = "merged-static";
  for (const b of buckets.values()) {
    if (b.geos.length < 2) {
      // Nothing to gain; keep it as its own mesh.
      const m = new THREE.Mesh(b.geos[0], b.mat);
      m.castShadow = b.cast; m.receiveShadow = b.receive;
      merged.add(m);
      continue;
    }
    const geo = mergeGeometries(b.geos, false);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, b.mat);
    m.castShadow = b.cast;
    m.receiveShadow = b.receive;
    merged.add(m);
  }
  for (const m of remove) m.removeFromParent();
  root.add(merged);
  return merged;
}
