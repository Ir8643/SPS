import * as THREE from "three";
import { GEAR, RELAY, type GameMap, type GearId, type WorldState } from "@sps/shared";

import { PAL } from "./palette.ts";
import { pickupModel } from "./viewmodel.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function softTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.6)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Cloud { group: THREE.Group; puffs: THREE.Sprite[]; seen: boolean }
interface GearMesh { obj: THREE.Object3D; led?: THREE.Object3D; seen: boolean; gear: GearId }

/** Draws thrown gear, smoke screens, hazard zones and blown-up barrels. */
export class WorldFx {
  readonly root = new THREE.Group();
  private gear = new Map<number, GearMesh>();
  private clouds = new Map<string, Cloud>();
  private soft = softTexture();
  private zoneFx: Array<{ obj: THREE.Object3D; kind: "fire" | "shock"; light: THREE.PointLight | null; seed: number }> = [];
  private props: THREE.Object3D | null = null;
  private t = 0;

  constructor(map: GameMap, private myTeamOf: () => number, lights = true) {
    this.addPads(map);
    this.addZips(map);
    for (const z of map.zones ?? []) {
      const w = z.max.x - z.min.x, d = z.max.z - z.min.z;
      const color = z.kind === "fire" ? 0xff6a1a : 0x5ad1ff;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.set((z.min.x + z.max.x) / 2, (z.y ?? 0) + 0.03, (z.min.z + z.max.z) / 2);
      const group = new THREE.Group();
      group.add(plane);
      if (z.kind === "fire") {
        for (let i = 0; i < 14; i++) {
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, color: i % 2 ? 0xffa53d : 0xff5a1f, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
          s.position.set(plane.position.x + (Math.random() - 0.5) * w * 0.8, 0.4, plane.position.z + (Math.random() - 0.5) * d * 0.8);
          s.userData.base = s.position.clone();
          s.userData.phase = Math.random() * 10;
          group.add(s);
        }
      } else {
        // Rails: a metal strip under the glow.
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, Math.min(d, 0.25)), new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.8, roughness: 0.3 }));
        rail.position.copy(plane.position).setY(0.06);
        group.add(rail);
      }
      const light = lights ? new THREE.PointLight(color, 4, z.kind === "fire" ? 9 : 6) : null;
      if (light) { light.position.copy(plane.position).setY(1); group.add(light); }
      this.root.add(group);
      this.zoneFx.push({ obj: group, kind: z.kind, light, seed: Math.random() * 10 });
    }
  }

  setProps(group: THREE.Object3D) { this.props = group; }

  /** Sentry turrets: tripod, body and barrel that turns, with a team-coloured strip. */
  private sentries = new Map<number, { obj: THREE.Group; head: THREE.Group; seen: boolean }>();
  private makeSentry(team: number) {
    const metal = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.6, roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24282d, metalness: 0.7, roughness: 0.4 });
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.75, 6), dark);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.sin(a) * 0.22, 0.34, Math.cos(a) * 0.22);
      leg.rotation.set(Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45);
      g.add(leg);
    }
    const head = new THREE.Group();
    head.position.y = 0.95;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.5), metal);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 8), dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.45);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.3), new THREE.MeshBasicMaterial({ color: team === this.myTeamOf() ? PAL.allyHex : PAL.enemyHex }));
    strip.position.y = 0.17;
    head.add(body, barrel, strip);
    g.add(head);
    this.root.add(g);
    return { obj: g, head, seen: true };
  }

  private updateSentries(list: NonNullable<WorldState["sentries"]>, dt: number) {
    for (const s of this.sentries.values()) s.seen = false;
    for (const s of list) {
      let m = this.sentries.get(s.id);
      if (!m) { m = this.makeSentry(s.team); this.sentries.set(s.id, m); m.obj.position.set(s.p[0], s.p[1], s.p[2]); m.head.rotation.y = s.yaw; }
      m.seen = true;
      let d = s.yaw - m.head.rotation.y;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      m.head.rotation.y += d * Math.min(1, dt * 15);
      // Blink in the last few seconds.
      m.obj.visible = s.left > 3 || Math.sin(this.t * 16) > -0.3;
    }
    for (const [id, m] of this.sentries) if (!m.seen) { this.root.remove(m.obj); this.sentries.delete(id); }
  }

  /** Ziplines: a dark cable with an anchor block and a short post at each end. Merged into two meshes for all lines. */
  private addZips(map: GameMap) {
    const zips = map.zips ?? [];
    if (!zips.length) return;
    const dark: THREE.BufferGeometry[] = [], gold: THREE.BufferGeometry[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (const z of zips) {
      const a = new THREE.Vector3(z.a.x, z.a.y, z.a.z), b = new THREE.Vector3(z.b.x, z.b.y, z.b.z);
      const cable = new THREE.CylinderGeometry(0.035, 0.035, a.distanceTo(b), 6);
      cable.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()));
      const mid = a.clone().add(b).multiplyScalar(0.5);
      cable.translate(mid.x, mid.y, mid.z);
      dark.push(cable);
      for (const end of [a, b]) {
        gold.push(new THREE.BoxGeometry(0.3, 0.3, 0.3).translate(end.x, end.y, end.z));
        dark.push(new THREE.CylinderGeometry(0.07, 0.09, 3.1, 8).translate(end.x, end.y - 1.55, end.z));
      }
    }
    this.root.add(
      new THREE.Mesh(mergeGeometries(dark.map((g) => g.toNonIndexed())), new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.8, roughness: 0.4 })),
      new THREE.Mesh(mergeGeometries(gold.map((g) => g.toNonIndexed())), new THREE.MeshStandardMaterial({ color: 0xd9a63a, metalness: 0.5, roughness: 0.5 })),
    );
  }

  /** Launch pads: a metal ring, a glowing disc and chevrons that rise toward the landing spot.
   * Rings and discs are merged and the chevrons are one instanced mesh, so every pad on a map costs three draws. No lights. */
  private padChevrons: THREE.InstancedMesh | null = null;
  private padYaws: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  private addPads(map: GameMap) {
    const pads = map.pads ?? [];
    if (!pads.length) return;
    const rings: THREE.BufferGeometry[] = [], discs: THREE.BufferGeometry[] = [];
    for (const p of pads) {
      rings.push(new THREE.CylinderGeometry(p.r + 0.12, p.r + 0.2, 0.12, 24).translate(p.at.x, p.at.y + 0.06, p.at.z).toNonIndexed());
      discs.push(new THREE.CircleGeometry(p.r, 24).rotateX(-Math.PI / 2).translate(p.at.x, p.at.y + 0.13, p.at.z).toNonIndexed());
      this.padYaws.push({ ...p.at, yaw: Math.atan2(p.to.x - p.at.x, p.to.z - p.at.z) });
    }
    this.root.add(
      new THREE.Mesh(mergeGeometries(rings), new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.7, roughness: 0.35 })),
      new THREE.Mesh(mergeGeometries(discs), new THREE.MeshBasicMaterial({ color: 0x5cf2b5, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    const shape = new THREE.Shape();
    shape.moveTo(-0.35, 0); shape.lineTo(0, 0.28); shape.lineTo(0.35, 0); shape.lineTo(0.35, 0.1); shape.lineTo(0, 0.38); shape.lineTo(-0.35, 0.1);
    const chev = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: 0x9dffd8, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), pads.length * 3);
    chev.frustumCulled = false;
    this.padChevrons = chev;
    this.root.add(chev);
  }

  private chevM = new THREE.Matrix4();
  private chevQ = new THREE.Quaternion();
  private chevP = new THREE.Vector3();
  private chevS = new THREE.Vector3();
  private updatePads() {
    const chev = this.padChevrons;
    if (!chev) return;
    let i = 0;
    for (const p of this.padYaws) {
      this.chevQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
      for (let k = 0; k < 3; k++) {
        const ph = (this.t * 0.9 + k / 3) % 1;
        const along = -0.4 + ph * 0.8;
        this.chevP.set(p.x + Math.sin(p.yaw) * along, p.y + 0.16 + ph * 0.9, p.z + Math.cos(p.yaw) * along);
        // Fade out at the top by shrinking to nothing.
        this.chevS.setScalar(ph < 0.92 ? 1 - ph * 0.4 : 0);
        chev.setMatrixAt(i++, this.chevM.compose(this.chevP, this.chevQ, this.chevS));
      }
    }
    chev.instanceMatrix.needsUpdate = true;
  }

  private makeGear(g: GearId, team: number): GearMesh {
    const def = GEAR[g];
    const group = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x2f3a2a, roughness: 0.6, metalness: 0.4 });
    let led: THREE.Object3D | undefined;
    if (def.trap) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.07, 16), new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.6, roughness: 0.4 }));
      group.add(disc);
      const color = team === this.myTeamOf() ? PAL.allyHex : PAL.enemyHex;
      // A blinking LED instead of a real light: adding lights mid-match recompiles shaders (a hitch on phones).
      led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      led.position.y = 0.06;
      group.add(led);
      if (g === "tesla") {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 6, 16), new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.9, roughness: 0.3 }));
        coil.rotation.x = Math.PI / 2;
        coil.position.y = 0.06;
        group.add(coil);
      }
    } else if (g === "talon") {
      // Blade and grip along z; the whole knife tumbles end over end in flight.
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.05, 0.2), new THREE.MeshStandardMaterial({ color: 0xc9d1d9, metalness: 0.9, roughness: 0.25 }));
      blade.position.z = -0.07;
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.1), dark);
      grip.position.z = 0.08;
      const spin = new THREE.Group();
      spin.name = "spin";
      spin.add(blade, grip);
      group.add(spin);
    } else if (g === "fog" || g === "daze") {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10), new THREE.MeshStandardMaterial({ color: g === "fog" ? 0x7d8a99 : 0xd9c34a, roughness: 0.5 }));
      group.add(can);
    } else if (g === "limpet") {
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12), new THREE.MeshStandardMaterial({ color: 0x5b2a2a, roughness: 0.5 }));
      group.add(puck);
      led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, toneMapped: false }));
      led.position.y = 0.04;
      group.add(led);
    } else {
      group.add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), dark));
    }
    group.traverse((o) => { o.castShadow = true; });
    this.root.add(group);
    return { obj: group, led, seen: true, gear: g };
  }

  private zoneMesh: { group: THREE.Group; wall: THREE.MeshBasicMaterial; ring: THREE.MeshBasicMaterial } | null = null;

  /** The Hotzone: a glowing translucent column tinted by who holds it. */
  private updateZone(z: WorldState["zone"], dt: number) {
    if (!z) { if (this.zoneMesh) this.zoneMesh.group.visible = false; return; }
    if (!this.zoneMesh) {
      const group = new THREE.Group();
      const wall = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const ring = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true), wall);
      cyl.position.y = 0.5;
      cyl.scale.set(z.r, 3.2, z.r);
      cyl.name = "wall";
      const disc = new THREE.Mesh(new THREE.RingGeometry(z.r - 0.18, z.r, 64), ring);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.05;
      group.add(cyl, disc);
      this.root.add(group);
      this.zoneMesh = { group, wall, ring };
    }
    const zm = this.zoneMesh;
    zm.group.visible = true;
    const target = new THREE.Vector3(z.x, 0, z.z);
    // Slide to a new spot quickly instead of popping.
    if (zm.group.position.distanceTo(target) > 0.05) zm.group.position.lerp(target, zm.group.position.lengthSq() === 0 ? 1 : Math.min(1, dt * 6));
    const mine = this.myTeamOf();
    const color = z.owner === 2 ? 0xfacc15 : z.owner === -1 ? 0xffffff : z.owner === mine ? PAL.allyHex : PAL.enemyHex;
    zm.wall.color.setHex(color);
    zm.ring.color.setHex(color);
    zm.wall.opacity = 0.14 + Math.sin(this.t * 3) * 0.05;
    const wall = zm.group.getObjectByName("wall");
    if (wall) wall.rotation.y += dt * 0.3;
  }

  private flagMeshes: Array<{ group: THREE.Group; wall: THREE.MeshBasicMaterial; ring: THREE.MeshBasicMaterial; fill: THREE.Mesh; fillMat: THREE.MeshBasicMaterial; letter: THREE.SpriteMaterial }> = [];

  /** Strongholds: a column per point with a floating letter and a capture-progress disc. */
  private updateFlags(list: NonNullable<WorldState["flags"]> | undefined) {
    if (!list) { for (const m of this.flagMeshes) m.group.visible = false; return; }
    const mine = this.myTeamOf();
    const teamHex = (t: number) => (t === mine ? PAL.allyHex : PAL.enemyHex);
    list.forEach((f, i) => {
      let m = this.flagMeshes[i];
      if (!m) {
        const group = new THREE.Group();
        const wall = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const ring = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(f.r, f.r, 2.4, 40, 1, true), wall);
        cyl.position.y = 1.2;
        const edge = new THREE.Mesh(new THREE.RingGeometry(f.r - 0.16, f.r, 48), ring);
        edge.rotation.x = -Math.PI / 2;
        edge.position.y = 0.05;
        const fillMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
        const fill = new THREE.Mesh(new THREE.CircleGeometry(f.r - 0.16, 40), fillMat);
        fill.rotation.x = -Math.PI / 2;
        fill.position.y = 0.04;
        const c = document.createElement("canvas");
        c.width = c.height = 64;
        const g = c.getContext("2d")!;
        g.fillStyle = "#fff";
        g.font = "bold 52px system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(f.label, 32, 35);
        const letter = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, depthTest: false });
        const sprite = new THREE.Sprite(letter);
        sprite.position.y = 3.4;
        sprite.scale.setScalar(1.3);
        sprite.renderOrder = 5;
        group.add(cyl, edge, fill, sprite);
        group.position.set(f.x, 0, f.z);
        this.root.add(group);
        m = { group, wall, ring, fill, fillMat, letter };
        this.flagMeshes[i] = m;
      }
      m.group.visible = true;
      const color = f.contested ? 0xfacc15 : f.owner === -1 ? 0xffffff : teamHex(f.owner);
      m.wall.color.setHex(color);
      m.ring.color.setHex(color);
      m.letter.color.setHex(color);
      m.wall.opacity = 0.12 + Math.sin(this.t * 3 + i) * 0.04;
      // The inner disc grows with capture progress, in the colour of the team pushing it.
      const amt = Math.abs(f.prog);
      m.fill.visible = amt > 0.01 && amt < 0.999;
      m.fill.scale.setScalar(Math.max(0.01, amt));
      m.fillMat.color.setHex(teamHex(f.prog > 0 ? 0 : 1));
    });
  }

  private siteMeshes: THREE.Group[] = [];
  private bombMesh: { group: THREE.Group; led: THREE.MeshBasicMaterial } | null = null;

  /** A floating letter sprite, drawn once. */
  private letterSprite(text: string, color: number) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.font = "bold 52px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 32, 35);
    const mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, depthWrite: false, depthTest: false });
    const s = new THREE.Sprite(mat);
    s.renderOrder = 5;
    return s;
  }

  /** Breach: amber site rings with their letters, and the planted charge with a blinking light. */
  private updateBreach(b: WorldState["breach"]) {
    if (!b) {
      for (const m of this.siteMeshes) m.visible = false;
      if (this.bombMesh) this.bombMesh.group.visible = false;
      return;
    }
    b.sites.forEach((s, i) => {
      let g = this.siteMeshes[i];
      if (!g) {
        g = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.RingGeometry(s.r - 0.2, s.r, 48), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        const wall = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r, 1.2, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        wall.position.y = 0.6;
        const letter = this.letterSprite(s.label, 0xfbbf24);
        letter.position.y = 3.2;
        letter.scale.setScalar(1.3);
        g.add(ring, wall, letter);
        g.position.set(s.x, 0, s.z);
        this.root.add(g);
        this.siteMeshes[i] = g;
      }
      g.visible = true;
    });
    if (!b.bomb) { if (this.bombMesh) this.bombMesh.group.visible = false; return; }
    if (!this.bombMesh) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.36), new THREE.MeshLambertMaterial({ color: 0x3f3f46 }));
      body.position.y = 0.14;
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.1), new THREE.MeshLambertMaterial({ color: 0xb45309 }));
      strap.position.y = 0.2;
      const led = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), led);
      dot.position.set(0.12, 0.3, 0);
      group.add(body, strap, dot);
      group.traverse((o) => { o.castShadow = true; });
      this.root.add(group);
      this.bombMesh = { group, led };
    }
    const bm = this.bombMesh;
    bm.group.visible = true;
    bm.group.position.set(b.bomb.x, b.bomb.y, b.bomb.z);
    // Blinks faster as the fuse runs down.
    const rate = 2 + (1 - Math.min(1, b.bomb.left / 35)) * 10;
    bm.led.color.setHex(Math.sin(this.t * rate * Math.PI) > 0 ? 0xff3b3b : 0x3a0d0d);
  }

  private drops = new Map<number, THREE.Object3D>();
  private dropRingMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.55, depthWrite: false });

  /** Dropped guns: hover just off the floor, turning slowly, with a soft ring under them. */
  private updateDrops(list: NonNullable<WorldState["drops"]>) {
    const seen = new Set<number>();
    for (const d of list) {
      seen.add(d.id);
      let g = this.drops.get(d.id);
      if (!g) {
        g = new THREE.Group();
        const gun = pickupModel(d.w);
        gun.name = "gun";
        const ring = new THREE.Mesh(this.ringGeo, this.dropRingMat);
        ring.rotation.x = -Math.PI / 2;
        ring.scale.setScalar(1.1);
        ring.position.y = -0.3;
        g.add(gun, ring);
        g.position.set(d.p[0], d.p[1] + 0.35, d.p[2]);
        g.userData.phase = d.id * 1.7;
        this.root.add(g);
        this.drops.set(d.id, g);
      }
      const gun = g.getObjectByName("gun");
      if (gun) {
        gun.rotation.y = this.t * 0.9 + (g.userData.phase as number);
        gun.position.y = Math.sin(this.t * 2 + (g.userData.phase as number)) * 0.05;
      }
    }
    for (const [id, g] of this.drops) if (!seen.has(id)) { this.root.remove(g); this.drops.delete(id); }
  }

  private cores = new Map<number, THREE.Group>();
  private coreGeo = new THREE.OctahedronGeometry(0.28, 0);
  private ringGeo = new THREE.TorusGeometry(0.5, 0.04, 6, 24);

  /** Harvest cores: spinning, bobbing gems in the dropper's team color (no lights). */
  private updateCores(list: NonNullable<WorldState["cores"]>, dt: number) {
    const seen = new Set<number>();
    for (const c of list) {
      seen.add(c.id);
      let g = this.cores.get(c.id);
      if (!g) {
        const color = c.team === this.myTeamOf() ? PAL.allyHex : PAL.enemyHex;
        g = new THREE.Group();
        const gem = new THREE.Mesh(this.coreGeo, new THREE.MeshBasicMaterial({ color }));
        const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.05;
        g.add(gem, ring);
        g.position.set(c.p[0], c.p[1], c.p[2]);
        g.userData.phase = Math.random() * 6;
        this.root.add(g);
        this.cores.set(c.id, g);
      }
      const gem = g.children[0]!;
      gem.position.y = 0.8 + Math.sin(this.t * 3 + (g.userData.phase as number)) * 0.12;
      gem.rotation.y += dt * 2.5;
    }
    for (const [id, g] of this.cores) if (!seen.has(id)) {
      this.root.remove(g);
      for (const m of g.children) ((m as THREE.Mesh).material as THREE.Material).dispose();
      this.cores.delete(id);
    }
  }

  /** Where a player is drawn right now, so a carried beacon rides the avatar instead of lagging it. Null hides it (my own). */
  carrierAt: (id: string) => { x: number; y: number; z: number } | null = () => null;
  private beaconMeshes: Array<{ base: THREE.Group; beacon: THREE.Group; mats: THREE.MeshBasicMaterial[] }> = [];

  /** Relay: a ring and pillar of light at each base, and a floating beacon crystal. */
  private updateBeacons(list: NonNullable<WorldState["beacons"]> | undefined) {
    if (!list) { for (const m of this.beaconMeshes) { m.base.visible = false; m.beacon.visible = false; } return; }
    const mine = this.myTeamOf();
    list.forEach((b, i) => {
      let m = this.beaconMeshes[i];
      if (!m) {
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false });
        const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const base = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.RingGeometry(RELAY.baseRadius - 0.18, RELAY.baseRadius, 48), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 0.25, 16), new THREE.MeshBasicMaterial({ color: 0x334155 }));
        pad.position.y = 0.12;
        base.add(ring, pad);
        base.position.set(b.home.x, 0, b.home.z);
        const beacon = new THREE.Group();
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), coreMat);
        crystal.scale.y = 1.6;
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 14, 8, 1, true), beamMat);
        beam.position.y = 7;
        beacon.add(crystal, beam);
        this.root.add(base, beacon);
        m = { base, beacon, mats: [ringMat, beamMat, coreMat] };
        this.beaconMeshes[i] = m;
      }
      const color = b.team === mine ? PAL.allyHex : PAL.enemyHex;
      for (const mat of m.mats) mat.color.setHex(color);
      m.base.visible = true;
      const at = b.carrier ? this.carrierAt(b.carrier) : { x: b.p[0], y: b.p[1], z: b.p[2] };
      m.beacon.visible = !!at;
      if (!at) return;
      // Carried: over the carrier's head. On the ground: bob and spin, blinking while dropped.
      m.beacon.position.set(at.x, at.y + (b.carrier ? 2.3 : 1.1 + Math.sin(this.t * 2 + i) * 0.12), at.z);
      m.beacon.rotation.y = this.t * 1.5;
      (m.mats[1]!).opacity = b.dropped > 0 ? (Math.sin(this.t * 8) > 0 ? 0.28 : 0.08) : 0.16;
    });
  }

  update(world: WorldState | null, dt: number) {
    this.t += dt;
    this.updatePads();
    for (const z of this.zoneFx) {
      const f = z.kind === "fire" ? 3 + Math.sin(this.t * 13 + z.seed) * 0.8 + Math.random() * 0.8 : Math.random() < 0.15 ? 6 : 1.5;
      if (z.light) z.light.intensity = f;
      if (z.kind === "fire") {
        z.obj.children.forEach((c) => {
          if (!(c instanceof THREE.Sprite)) return;
          const ph = (this.t * 1.4 + (c.userData.phase as number)) % 1;
          const base = c.userData.base as THREE.Vector3;
          c.position.set(base.x, 0.2 + ph * 1.6, base.z);
          c.scale.setScalar(0.9 * (1 - ph) + 0.2);
          (c.material as THREE.SpriteMaterial).opacity = 1 - ph;
        });
      }
    }
    if (!world) return;
    this.updateZone(world.zone, dt);
    this.updateFlags(world.flags);
    this.updateBeacons(world.beacons);
    this.updateDrops(world.drops ?? []);
    this.updateBreach(world.breach);
    for (const m of this.gear.values()) m.seen = false;
    for (const g of world.gear) {
      let m = this.gear.get(g.id);
      if (!m) { m = this.makeGear(g.g, g.team); this.gear.set(g.id, m); }
      m.seen = true;
      // Ease toward the server position (20 Hz) so flight looks smooth.
      const target = new THREE.Vector3(g.p[0], g.p[1], g.p[2]);
      if (GEAR[g.g].impact) {
        // Knives face where they fly and tumble until they stick.
        const dx = target.x - m.obj.position.x, dz = target.z - m.obj.position.z;
        if (!g.armed && Math.hypot(dx, dz) > 0.01 && m.obj.position.lengthSq() > 0) m.obj.rotation.y = Math.atan2(dx, dz) + Math.PI;
        const spin = m.obj.getObjectByName("spin");
        if (spin && !g.armed) spin.rotation.x -= dt * 22;
      } else if (!GEAR[g.g].trap) m.obj.rotation.x += dt * 8;
      m.obj.position.lerp(target, m.obj.position.lengthSq() === 0 ? 1 : Math.min(1, dt * 18));
      if (m.led) m.led.visible = GEAR[g.g].trap ? g.armed && Math.sin(this.t * 8) > 0.2 : Math.sin(this.t * 14) > 0;
    }
    for (const [id, m] of this.gear) if (!m.seen) { this.root.remove(m.obj); this.gear.delete(id); }
    this.updateCores(world.cores ?? [], dt);
    this.updateSentries(world.sentries ?? [], dt);

    for (const c of this.clouds.values()) c.seen = false;
    for (const s of world.smoke) {
      const key = s.p.join(",");
      let c = this.clouds.get(key);
      if (!c) {
        const group = new THREE.Group();
        group.position.set(s.p[0], s.p[1], s.p[2]);
        const puffs: THREE.Sprite[] = [];
        for (let i = 0; i < 46; i++) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, color: 0xc9ccd0, transparent: true, depthWrite: false, opacity: 0 }));
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * s.r * 0.85;
          sp.position.set(Math.cos(a) * r, (Math.random() - 0.4) * s.r * 0.6, Math.sin(a) * r);
          sp.scale.setScalar(s.r * (0.9 + Math.random() * 0.6));
          sp.userData.drift = new THREE.Vector3((Math.random() - 0.5) * 0.3, Math.random() * 0.15, (Math.random() - 0.5) * 0.3);
          group.add(sp);
          puffs.push(sp);
        }
        this.root.add(group);
        c = { group, puffs, seen: true };
        this.clouds.set(key, c);
      }
      c.seen = true;
      const fadeIn = Math.min(1, (GEAR.fog.smoke!.duration - s.left) / 0.8);
      const fadeOut = Math.min(1, s.left / 1.5);
      for (const p of c.puffs) {
        (p.material as THREE.SpriteMaterial).opacity = 0.85 * fadeIn * fadeOut;
        p.position.addScaledVector(p.userData.drift as THREE.Vector3, dt);
      }
    }
    for (const [k, c] of this.clouds) if (!c.seen) { this.root.remove(c.group); this.clouds.delete(k); }

    if (this.props) {
      const down = new Set(world.down);
      for (const child of this.props.children) {
        const idx = child.userData.prop as number | undefined;
        if (idx !== undefined) child.visible = !down.has(idx);
      }
    }
  }
}
