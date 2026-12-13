import * as THREE from "three";
import { MAPS, type MapId, type WeaponId } from "@sps/shared";
import { loadAssets } from "./assets.ts";
import { Avatar, buildMap, buildProps } from "./world.ts";
import { applyAtmosphere, type Particles } from "./atmosphere.ts";
import { PRESETS, type QualityPreset } from "./quality.ts";

/** Squads posed around the map for the title screen. */
const POSES: Array<{ kind: "soldier" | "enemy"; x: number; z: number; yaw: number; weapon: WeaponId; crouch?: boolean }> = [
  { kind: "soldier", x: -1.3, z: -14.2, yaw: 0.3, weapon: "vanta" },
  { kind: "soldier", x: 0.2, z: -15, yaw: 0, weapon: "longbow" },
  { kind: "soldier", x: 1.7, z: -14, yaw: -0.35, weapon: "breaker" },
  { kind: "enemy", x: -9, z: -4.5, yaw: 0.6, weapon: "kestrel" },
  { kind: "enemy", x: 9.5, z: -6, yaw: -0.4, weapon: "hammer" },
];

/**
 * A slow, cheap 3D scene behind the main menu: a real map with idle squads,
 * orbiting camera. It pauses itself whenever the menu is hidden.
 */
export class MenuBackdrop {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.1, 300);
  private avatars: Avatar[] = [];
  private particles: Particles | null = null;
  private skip = false;
  private clock = new THREE.Clock();
  private raf = 0;
  private t = 0;

  constructor(private readonly host: HTMLElement, mapId: MapId = "downtown", private readonly q: QualityPreset = PRESETS.high) {
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "low-power" });
    } catch {
      return; // No WebGL: the CSS gradient stays as the backdrop.
    }
    const r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio, q.shadows ? 1.25 : 0.75));
    r.domElement.className = "menu-bg";
    host.prepend(r.domElement);
    const map = MAPS[mapId];
    this.scene.add(buildMap(map));
    this.particles = applyAtmosphere(this.scene, map, { shadows: false, shadowSize: 0, detail: q.detail }).particles;
    void loadAssets().then(() => {
      this.scene.add(buildProps(map));
      for (const p of POSES) {
        const av = new Avatar(p.kind, p.kind === "soldier" ? 0x3b82f6 : 0xef4444);
        this.avatars.push(av);
        this.scene.add(av.root);
        av.update(0, { x: p.x, y: 0, z: p.z, yaw: p.yaw, pitch: 0, crouch: !!p.crouch, slide: false, alive: true, weapon: p.weapon });
      }
    });
    addEventListener("resize", this.resize);
    this.resize();
    this.loop();
  }

  private resize = () => {
    if (!this.renderer) return;
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  };

  private emoteIn = 3;

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, this.clock.getDelta());
    if (!this.renderer || this.host.hidden || document.hidden) return;
    // Low preset: 30 fps is plenty for a menu and saves battery.
    if (!this.q.shadows && (this.skip = !this.skip)) return;
    this.t += dt;
    const a = Math.sin(this.t * 0.06) * 0.35;
    this.camera.position.set(0.2 + Math.sin(a) * 7.5, 1.7 + Math.sin(this.t * 0.13) * 0.15, -14.5 - Math.cos(a) * 8.5);
    this.camera.lookAt(0.2, 2.4, -9);
    // Now and then someone in the squad waves or nods.
    this.emoteIn -= dt;
    if (this.emoteIn <= 0) {
      this.emoteIn = 5 + Math.random() * 6;
      this.avatars[Math.floor(Math.random() * this.avatars.length)]?.emote(Math.random() < 0.5 ? "Wave" : "Yes");
    }
    POSES.forEach((p, i) => this.avatars[i]?.update(dt, { x: p.x, y: 0, z: p.z, yaw: p.yaw + Math.sin(this.t * 0.4 + i) * 0.08, pitch: 0, crouch: !!p.crouch, slide: false, alive: true, weapon: p.weapon }));
    this.particles?.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    removeEventListener("resize", this.resize);
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer?.domElement.remove();
  }
}
