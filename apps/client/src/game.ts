import * as THREE from "three";
import {
  MAPS, MODES, PLAYER, QUICK_CHAT, TICK_RATE, TICK_SECONDS,
  activeWeapon, cloneMove, cloneWeapon, emptyInput, eyeHeight, lookDir, newMoveState, newWeaponState,
  playerHeight, rayWorld, sourceName, GEAR, WEAPONS, STREAKS, nextStreak, overdriveMods, perkMods, validPerks, type PerkMods, type SelfState, type WorldState, recoilFor, spreadOffset, stepMovement, stepWeapon, weapon,
  type GameEvent, type GameMap, type MapId, type ModeId, type MoveState, type NetPlayer, type Phase,
  type PlayerInput, type ServerMessage, type TimeOfDay, type Vec3, type WeaponState,
  jumpVelocity,
  maxHealthFor, SPRAY, sprayHit, nearestDrop, BREACH, siteAt, RELAY, isRoundMode, JUGG, gravityFor, speedFor, MUTATORS, type Mutator, modeLimits, MATCH_LENGTHS, type MatchLength,
} from "@sps/shared";
import type { Sfx } from "./audio.ts";
import type { Hud } from "./hud.ts";
import type { Connection } from "./net.ts";
import type { Settings } from "./settings.ts";
import { Avatar, FFA_ENEMY, TEAM_COLORS, buildMap, buildProps } from "./world.ts";
import { applyAtmosphere, ATMO, type Particles, type Rain } from "./atmosphere.ts";
import { loadAssets } from "./assets.ts";
import { WorldFx } from "./worldfx.ts";
import { PAL } from "./palette.ts";
import { Sprays } from "./sprays.ts";
import { Decals } from "./decals.ts";
import { Ropes } from "./ropes.ts";
import { Course, fmtTime } from "./course.ts";
import { Radar } from "./radar.ts";
import { announcer } from "./announcer.ts";
import { emptyMatchStats, type MatchStats } from "./profile.ts";
import { ViewModel } from "./viewmodel.ts";
import { Keys, keyName } from "./keybinds.ts";
import { Gamepads, PAD, lookCurve, type PadState } from "./gamepad.ts";
import { Tips } from "./tips.ts";
import { mergeStatic } from "./merge.ts";
import { DynamicResolution, resolveQuality, type QualityPreset } from "./quality.ts";
import { tickCamo } from "./camo.ts";
import { TOUCH, TouchControls } from "./touch.ts";

/** Test hook: `?autotest` accepts input without pointer lock (headless browsers). */
const KILLCAM_SECONDS = 2.6;
const FORCE_LOCK = new URLSearchParams(location.search).has("autotest");

/** Remote players are drawn this many ticks in the past (100 ms). */
const INTERP_TICKS = 6;

interface Snap { tick: number; players: Map<string, NetPlayer> }
interface Fx { obj: THREE.Object3D; life: number; max: number; update?: (t: number) => void }

const angleLerp = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private vmScene = new THREE.Scene();
  private vmCamera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  private viewmodel = new ViewModel();
  private map: GameMap;

  // Local prediction
  private move: MoveState;
  private weapon: WeaponState;
  private pending: PlayerInput[] = [];
  private seq = 0;
  private yaw = 0;
  private pitch = 0;
  private correction = new THREE.Vector3();
  private lastCorrection = 0;
  private alive = false;
  private hp: number = PLAYER.maxHealth;
  private respawnIn = 0;
  private wantSlot = 0;

  // Server state
  private snaps: Snap[] = [];
  private tickOffset: number | null = null;
  private latest: NetPlayer[] = [];
  private teamScore: [number, number] = [0, 0];
  private timeLeft = 0;
  phase: Phase = "countdown";
  names = new Map<string, string>();
  cards = new Map<string, string>();
  /** This player's stats for the current match (for the career profile). */
  stats: MatchStats = emptyMatchStats();

  // Input
  private keys = new Set<string>();
  private particles: Particles | null = null;
  private readonly quality: QualityPreset;
  private readonly dynRes: DynamicResolution;
  /** Fixed set of explosion lights, reused, so the light count never changes mid-match. */
  private lightPool: THREE.PointLight[] = [];
  private nextLight = 0;
  private stopAmbience: () => void = () => {};
  private touch: TouchControls | null = null;
  private touchActive = false;
  /** A controller is driving the game; it plays without pointer lock. */
  private padActive = false;
  private pads = new Gamepads();
  private pad: PadState | null = null;
  private padSprint = false;
  private mouse = { left: false, right: false };
  private reloadPressed = false;
  private meleePressed = false;
  private showBoard = false;
  private showDebug = false;

  // Rendering
  private avatars = new Map<string, Avatar>();
  private fx: Fx[] = [];
  private bob = 0;
  private eyeSmooth: number = PLAYER.eyeHeight;
  private tilt = 0;
  private keymap = new Keys();
  private tips: Tips;
  private prevYaw = 0;
  private prevPitch = 0;
  private camLandY = 0;
  private camLandV = 0;
  private reloadTotal = 1;
  private acc = 0;
  private last = performance.now();
  private raf = 0;
  private fps = 0;
  private running = true;
  private disposers: Array<() => void> = [];
  private lastAmmoReload = 0;
  private wasSliding = false;
  private wasGrounded = true;
  private worldFx: WorldFx;
  private world: WorldState | null = null;
  private stun = 0;
  private gearSelf: Pick<SelfState, "lethal" | "tactical"> | null = null;
  private mods: PerkMods;
  private radar: Radar;
  private plates = document.querySelector("#nameplates") as HTMLDivElement;
  private plateEls = new Map<string, HTMLDivElement>();
  private streak = 0;
  private multi = 0;
  private lastKillAt = -99;
  private lastKiller: string | null = null;
  private anyKill = false;
  private lead = 0;
  private saidLastKill = false;
  private lastPhase: Phase = "countdown";
  private lethalPressed = false;
  private tacticalPressed = false;

  private limits = modeLimits("tdm");
  /** Lobby match length: sets the score limit the HUD and announcer use. */
  setLength(length: MatchLength = "normal") {
    this.limits = modeLimits(this.mode, length);
    this.hud.scoreLimit = this.limits.scoreLimit;
    if (length !== "normal") this.hud.tag += ` &middot; ${MATCH_LENGTHS[length].name}`;
  }

  private amJugg = false;
  private mutator: Mutator = "none";
  /** Lobby mutator: gravity for prediction, and a tag on the HUD. */
  setMutator(m: Mutator = "none") {
    this.mutator = m;
    if (m !== "none") this.hud.tag += ` &middot; ${MUTATORS[m].name}`;
  }
  private hardcore = false;
  /** Hardcore: low health and a stripped HUD. */
  setHardcore(on: boolean) {
    this.hardcore = on;
    this.hud.maxHp = maxHealthFor(on);
    this.hud.tag = on ? " &middot; Hardcore" : "";
    this.hp = Math.min(this.hp, this.hud.maxHp);
    document.body.classList.toggle("hardcore", on);
  }

  constructor(
    private readonly conn: Connection,
    private readonly myId: string,
    readonly mode: ModeId,
    mapId: MapId,
    private readonly tod: TimeOfDay,
    private settings: Settings,
    private readonly sfx: Sfx,
    private readonly hud: Hud,
    private readonly onPause: () => void,
  ) {
    this.map = MAPS[mapId];
    // Practice modes explain themselves; everything else gets its rules the first time.
    this.tips = mode === "range" || mode === "parkour" ? new Tips() : new Tips(mode, `${MODES[mode].name}: ${MODES[mode].blurb}`);
    // One Shot has no gear or streaks: hide their HUD.
    document.body.classList.toggle("nogear", mode === "oneshot" || mode === "parkour");
    if (mode === "parkour" && this.map.course) this.course = new Course(this.map.id, this.map.course, this.map.courseHints);
    this.limits = modeLimits(mode);
    this.hud.scoreLimit = this.limits.scoreLimit;
    this.mods = perkMods(validPerks(settings.perks));
    this.quality = resolveQuality(settings.quality);
    this.dynRes = new DynamicResolution(this.quality);
    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality.antialias, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.dynRes.dpr);
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.domElement.id = "game-canvas";
    document.body.prepend(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 400);
    this.camera.rotation.order = "YXZ";
    const mapMesh = buildMap(this.map, this.tod === "snow");
    mergeStatic(mapMesh);
    this.scene.add(mapMesh);
    this.radar = new Radar(this.map);
    this.hud.root.appendChild(this.radar.canvas);
    if (TOUCH) this.touch = new TouchControls(settings.touchScale ?? 1);
    if (this.touch) { this.touch.root.hidden = true; this.hud.root.appendChild(this.touch.root); }
    this.worldFx = new WorldFx(this.map, () => this.teamOf(this.myId), this.quality.lights > 0);
    this.decals = new Decals(this.scene, this.map.boxes);
    this.worldFx.carrierAt = (id) => (id === this.myId ? null : this.avatars.get(id)?.root.position ?? null);
    this.scene.add(this.worldFx.root);
    this.scene.add(this.sprays.root);
    this.scene.add(this.ropes.root);
    if (this.course) this.scene.add(this.course.root);
    void loadAssets().then(() => {
      if (!this.running) return;
      const props = buildProps(this.map);
      // Barrels can be blown up and hidden, so they stay separate; everything else is baked.
      mergeStatic(props, (o) => !!o.userData.dynamic);
      this.scene.add(props);
      this.worldFx.setProps(props);
    });
    const atmo = applyAtmosphere(this.scene, this.map, this.quality, this.tod);
    this.particles = atmo.particles;
    this.rain = atmo.rain;
    // Brightness scales the two scene lights; their base strength is kept so the slider can move live.
    this.lights = [[atmo.sun, atmo.sun.intensity], [atmo.hemi, atmo.hemi.intensity]];
    this.applyBrightness();
    for (let i = 0; i < this.quality.lights; i++) { const l = new THREE.PointLight(0xff9a40, 0, 15); this.lightPool.push(l); this.scene.add(l); }
    this.stopAmbience = this.sfx.ambience(atmo.ambience);
    // A storm keeps the map's own bed under the rain.
    if (atmo.ambience !== ATMO[this.map.id].ambience) { const rain = this.stopAmbience, bed = this.sfx.ambience(ATMO[this.map.id].ambience); this.stopAmbience = () => { rain(); bed(); }; }
    this.vmScene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(1, 2, 1);
    this.vmScene.add(key, this.viewmodel.root);
    this.vmCamera.aspect = innerWidth / innerHeight;
    this.vmCamera.updateProjectionMatrix();

    this.move = newMoveState({ x: 0, y: 0, z: 0 });
    this.weapon = newWeaponState(["vanta", "hammer"]);
    this.keymap.set(settings.keys ?? {});
    this.bindInput();
    this.conn.onMessage((m) => this.onServer(m));
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------- input

  private bindInput() {
    const canvas = this.renderer.domElement;
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
      addEventListener(type, fn as EventListener);
      this.disposers.push(() => removeEventListener(type, fn as EventListener));
    };
    on("keydown", (e) => {
      if (e.code === "Tab") { e.preventDefault(); this.showBoard = true; }
      if (!this.locked) return;
      this.keys.add(e.code);
      const kb = this.keymap;
      if (kb.is("reload", e.code)) this.reloadPressed = true;
      if (kb.is("melee", e.code)) this.meleePressed = true;
      if (kb.is("slot1", e.code) && !this.chatOpen) this.wantSlot = 0;
      if (kb.is("slot2", e.code) && !this.chatOpen) this.wantSlot = 1;
      if (kb.is("lethal", e.code)) this.lethalPressed = true;
      if (kb.is("inspect", e.code)) this.viewmodel.inspect();
      if (kb.is("ping", e.code)) this.ping();
      if (kb.is("chat", e.code)) this.toggleChat();
      if (kb.is("spray", e.code)) this.spray();
      if (kb.is("use", e.code)) this.pickup();
      if (this.chatOpen && /^Digit[1-8]$/.test(e.code)) { this.say(Number(e.code.slice(5)) - 1); return; }
      if (kb.is("tactical", e.code)) this.tacticalPressed = true;
      if (e.code === "F3") { e.preventDefault(); this.showDebug = !this.showDebug; }
      if (this.killcam && (kb.is("jump", e.code) || kb.is("melee", e.code))) this.stopKillcam();
      else if (this.spectating && kb.is("jump", e.code) && !e.repeat) this.spectateNext();
      if (kb.is("crouch", e.code) && !e.repeat && this.settings.toggleCrouch) this.crouchToggled = !this.crouchToggled;
      // Sprinting stands you up and drops a toggled aim.
      if (kb.is("sprint", e.code) && !e.repeat) { this.crouchToggled = false; this.adsToggled = false; }
      if (kb.is("jump", e.code) || kb.is("crouch", e.code) || e.code.startsWith("Arrow")) e.preventDefault();
    });
    on("keyup", (e) => {
      this.keys.delete(e.code);
      if (e.code === "Tab") this.showBoard = false;
    });
    on("mousemove", (e) => {
      // With a controller and no pointer lock, a stray mouse must not turn the camera.
      if (!this.locked || (this.padActive && !FORCE_LOCK && document.pointerLockElement !== this.renderer.domElement)) return;
      const zoom = 1 + (activeWeapon(this.weapon).zoom - 1) * this.weapon.ads;
      const adsK = 1 + ((this.settings.adsSens ?? 1) - 1) * this.weapon.ads;
      const k = (0.0022 * this.settings.sensitivity * adsK / zoom) * (this.stun > 0 ? 0.45 : 1);
      this.yaw -= e.movementX * k;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * k));
    });
    on("mousedown", (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 0 && this.spectating) this.spectateNext();
      if (e.button === 2) { if (this.settings.toggleAds) this.adsToggled = !this.adsToggled; else this.mouse.right = true; }
      if (e.button === 1) { e.preventDefault(); this.ping(); }
    });
    on("mouseup", (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    on("wheel", () => { if (this.locked) this.wantSlot = 1 - this.wantSlot; });
    on("resize", () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.vmCamera.aspect = innerWidth / innerHeight;
      this.vmCamera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });
    on("contextmenu", (e) => e.preventDefault());
    const lockChange = () => {
      if (!this.locked) {
        this.keys.clear();
        this.mouse.left = this.mouse.right = false;
        this.toggleChat(false);
        if (this.running) this.onPause();
      }
    };
    document.addEventListener("pointerlockchange", lockChange);
    this.disposers.push(() => document.removeEventListener("pointerlockchange", lockChange));
    canvas.addEventListener("click", () => this.lock());
  }

  get locked() { return document.pointerLockElement === this.renderer.domElement || FORCE_LOCK || this.touchActive || this.padActive; }
  lock() {
    if (this.touch) {
      this.touchActive = true;
      this.touch.root.hidden = false;
      document.body.classList.remove("unlocked");
      if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape")).catch(() => {});
      return;
    }
    void this.renderer.domElement.requestPointerLock?.();
  }

  /** Controller: sticks, triggers and one-shot buttons, once per frame. Start pauses and resumes. */
  private pollPad(dt: number) {
    const p = this.pads.poll();
    this.pad = p;
    if (!p) { if (this.padActive) { this.padActive = false; if (this.running && !this.locked) this.onPause(); } return; }
    if (!this.padActive) {
      // Start (or A) from the pause screen picks the controller up.
      if (p.pressed(PAD.START) || (p.pressed(PAD.A) && !this.locked)) {
        this.padActive = true;
        dispatchEvent(new Event("sps-resume"));
      }
      return;
    }
    if (p.pressed(PAD.START)) { this.padActive = false; this.onPause(); return; }
    const zoom = 1 + (activeWeapon(this.weapon).zoom - 1) * this.weapon.ads;
    const assist = this.settings.aimAssist !== false ? this.aimTarget() : null;
    // Aim assist: the stick slows down over an enemy, and aiming in pulls gently toward them.
    const slow = assist ? 0.55 : 1;
    const k = (3.4 * (this.settings.padSens ?? 1) / zoom) * (this.stun > 0 ? 0.45 : 1) * dt * slow;
    this.yaw -= lookCurve(p.lookX) * k;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - lookCurve(p.lookY) * k * 0.8));
    if (assist && this.weapon.ads > 0.5) {
      const pull = Math.min(1, dt * 6);
      this.yaw += assist.dyaw * pull;
      this.pitch += assist.dpitch * pull;
    }
    if (p.pressed(PAD.X)) this.reloadPressed = true;
    if (p.pressed(PAD.Y)) this.wantSlot = 1 - this.wantSlot;
    if (p.pressed(PAD.RB)) this.lethalPressed = true;
    if (p.pressed(PAD.LB)) this.tacticalPressed = true;
    if (p.pressed(PAD.R3)) this.meleePressed = true;
    if (p.pressed(PAD.UP)) this.ping();
    if (p.pressed(PAD.RIGHT)) this.viewmodel.inspect();
    if (p.pressed(PAD.LEFT)) this.spray();
    if (p.pressed(PAD.DOWN)) this.pickup();
    this.padUse = p.held(PAD.DOWN);
    // Click the left stick to sprint; it stays on until you let go of the stick. Click again for tactical sprint.
    if (p.pressed(PAD.L3)) this.padSprint = true;
    if (Math.hypot(p.moveX, p.moveY) < 0.3) this.padSprint = false;
    this.showBoard = p.held(PAD.BACK) || (this.showBoard && this.keys.has("Tab"));
    if (this.killcam && (p.pressed(PAD.A) || p.pressed(PAD.R3))) this.stopKillcam();
    else if (this.spectating && p.pressed(PAD.A)) this.spectateNext();
  }

  /** The visible enemy closest to the crosshair, if one is within a few degrees, and how far to turn to reach them. */
  private aimTarget(): { dyaw: number; dpitch: number } | null {
    const eye = this.camera.position;
    const look = lookDir(this.yaw, this.pitch);
    const teams = MODES[this.mode].teams;
    const me = this.teamOf(this.myId);
    let best: { dyaw: number; dpitch: number; ang: number } | null = null;
    for (const p of this.latest) {
      if (!p.alive || p.id === this.myId || (teams && p.team === me)) continue;
      const c = new THREE.Vector3(p.pos.x, p.pos.y + 1.2, p.pos.z);
      const d = c.distanceTo(eye);
      if (d > 75 || d < 0.5) continue;
      const to = c.clone().sub(eye).normalize();
      const ang = Math.acos(Math.max(-1, Math.min(1, to.x * look.x + to.y * look.y + to.z * look.z)));
      // About a body width either side, never less than 2 degrees.
      if (ang > Math.max(0.045, 1.1 / d) || (best && ang > best.ang)) continue;
      if (rayWorld({ x: eye.x, y: eye.y, z: eye.z }, { x: to.x, y: to.y, z: to.z }, this.map.boxes, d) < d - 0.6) continue;
      let dyaw = Math.atan2(-to.x, -to.z) - this.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      best = { dyaw, dpitch: Math.asin(Math.max(-1, Math.min(1, to.y))) - this.pitch, ang };
    }
    return best;
  }

  /** Apply touch look and one-shot buttons once per frame. */
  private pollTouch() {
    const t = this.touch;
    if (!t || !this.touchActive) return;
    const [dx, dy] = t.takeLook();
    const zoom = 1 + (activeWeapon(this.weapon).zoom - 1) * this.weapon.ads;
    const assist = this.settings.aimAssist !== false && (dx || dy) ? this.aimTarget() : null;
    const k = (0.0042 * (this.settings.touchSens ?? 1) / zoom) * (this.stun > 0 ? 0.45 : 1) * (assist ? 0.6 : 1);
    this.yaw -= dx * k;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * k));
    if (t.take("reload")) this.reloadPressed = true;
    if (t.take("melee")) this.meleePressed = true;
    if (t.take("swap")) this.wantSlot = 1 - this.wantSlot;
    if (t.take("lethal")) this.lethalPressed = true;
    if (t.take("tactical")) this.tacticalPressed = true;
    if (t.take("board")) this.showBoard = !this.showBoard;
    if (t.take("ping")) this.ping();
    if (t.take("chat")) this.toggleChat();
    if (t.take("pause")) {
      this.touchActive = false;
      t.reset();
      t.root.hidden = true;
      this.onPause();
    }
  }
  private overdrive = 0;
  /** Perk modifiers, plus Overdrive while it runs; must match the server for prediction. */
  private liveMods(): PerkMods { return this.overdrive > 0 ? overdriveMods(this.mods) : this.mods; }
  private lights: Array<[THREE.Light, number]> = [];
  private applyBrightness() { const b = this.settings.brightness ?? 1; for (const [l, base] of this.lights) l.intensity = base * b * (1 + this.flash * 1.6); }
  private rain: Rain | null = null;
  /** Lightning: 0..1 flash strength, and when the next strike comes. */
  private flash = 0;
  private nextStrike = 6 + Math.random() * 8;
  private thunderIn = -1;
  private thunderNear = 0.5;
  private updateStorm(dt: number) {
    if (!this.rain) return;
    this.rain.update(dt, this.camera.position);
    this.nextStrike -= dt;
    if (this.nextStrike <= 0) {
      this.nextStrike = 9 + Math.random() * 14;
      this.flash = 1;
      this.thunderNear = 0.3 + Math.random() * 0.7;
      // Closer strikes boom sooner.
      this.thunderIn = 0.3 + (1 - this.thunderNear) * 2.5;
    }
    if (this.thunderIn > 0 && (this.thunderIn -= dt) <= 0) this.sfx.thunder(this.thunderNear);
    if (this.flash > 0) {
      // Two quick flickers, then fade.
      this.flash = Math.max(0, this.flash - dt * 3.2);
      const f = this.flash;
      const shaped = f > 0.75 ? 1 : f > 0.6 ? 0.25 : f;
      const save = this.flash;
      this.flash = shaped;
      this.applyBrightness();
      this.flash = save;
      if (save === 0) this.applyBrightness();
    }
  }
  applySettings(s: Settings) { this.settings = s; this.keymap.set(s.keys ?? {}); this.sfx.volume = s.volume; this.mods = perkMods(validPerks(s.perks)); this.pads.strength = s.rumble === false ? 0 : 1; this.applyBrightness(); }
  setFakeLag(ms: number) { this.conn.fakeLagMs = ms; this.conn.fakeJitterMs = ms > 0 ? ms * 0.1 : 0; }

  private sampleInput(): PlayerInput {
    const k = this.keys;
    const input = emptyInput(++this.seq);
    const kb = this.keymap;
    input.forward = (kb.held("forward", k) ? 1 : 0) - (kb.held("back", k) ? 1 : 0);
    input.right = (kb.held("right", k) ? 1 : 0) - (kb.held("left", k) ? 1 : 0);
    const t = this.touchActive ? this.touch : null;
    if (t) { input.forward = t.moveY; input.right = t.moveX; }
    const pad = this.padActive ? this.pad : null;
    if (pad && (pad.moveX || pad.moveY)) { input.forward = pad.moveY; input.right = pad.moveX; }
    input.yaw = this.yaw;
    input.pitch = this.pitch;
    input.jump = kb.held("jump", k);
    input.sprint = kb.held("sprint", k);
    if (!this.alive) this.adsToggled = this.crouchToggled = false;
    input.crouch = this.settings.toggleCrouch ? this.crouchToggled : kb.held("crouch", k);
    input.fire = this.mouse.left;
    input.ads = this.settings.toggleAds ? this.adsToggled : this.mouse.right;
    if (this.course && this.reloadPressed) this.restartRun();
    input.reload = this.reloadPressed;
    input.melee = this.meleePressed;
    input.slot = this.wantSlot;
    input.lethal = this.lethalPressed;
    input.tactical = this.tacticalPressed;
    if (pad) {
      input.jump ||= pad.held(PAD.A);
      input.crouch ||= pad.held(PAD.B);
      input.sprint ||= this.padSprint;
      input.fire ||= pad.held(PAD.RT);
      input.ads ||= pad.held(PAD.LT);
    }
    if (t) {
      input.jump ||= t.held.jump;
      input.crouch ||= t.held.crouch;
      input.sprint ||= t.sprint;
      input.fire ||= t.held.fire;
      input.ads ||= t.held.ads;
    }
    this.lethalPressed = false;
    this.tacticalPressed = false;
    input.viewTick = this.renderTick();
    this.reloadPressed = false;
    this.meleePressed = false;
    return input;
  }

  // ------------------------------------------------------------- network

  private serverTickNow(): number {
    return performance.now() * (TICK_RATE / 1000) + (this.tickOffset ?? 0);
  }
  private renderTick(): number { return this.serverTickNow() - INTERP_TICKS; }

  private onServer(m: ServerMessage) {
    if (m.t !== "snap") return;
    const sample = m.tick - performance.now() * (TICK_RATE / 1000);
    if (this.tickOffset === null || Math.abs(sample - this.tickOffset) > 30) this.tickOffset = sample;
    else this.tickOffset += (sample - this.tickOffset) * 0.05;

    this.snaps.push({ tick: m.tick, players: new Map(m.players.map((p) => [p.id, p])) });
    while (this.snaps.length > 160) this.snaps.shift();
    this.latest = m.players;
    this.teamScore = m.teamScore;
    this.timeLeft = m.timeLeft;
    const me = m.players.find((p) => p.id === this.myId);
    if (me) this.hp = me.hp;

    this.world = m.world;
    if (m.self) {
      this.stun = m.self.stun;
      const od = m.self.overdrive ?? 0;
      if ((od > 0) !== (this.overdrive > 0)) this.hud.root.classList.toggle("overdrive", od > 0);
      this.overdrive = od;
      this.gearSelf = { lethal: m.self.lethal, tactical: m.self.tactical };
      const wasAlive = this.alive;
      this.alive = m.self.respawnIn <= 0 && (me?.alive ?? false);
      if (this.mode === "juggernaut") {
        const jugg = me?.level === 1;
        if (jugg !== this.amJugg) {
          this.amJugg = jugg;
          this.hud.maxHp = jugg ? JUGG.hp : maxHealthFor(this.hardcore);
          if (jugg) { this.hud.medal("Juggernaut", "Only you score now. Don't go down."); this.sfx.streak(true); }
        }
      }
      this.respawnIn = m.self.respawnIn;
      const before = new THREE.Vector3(this.move.pos.x, this.move.pos.y, this.move.pos.z);
      let mv = cloneMove(m.self.move);
      const ws = cloneWeapon(m.self.weapon);
      this.pending = this.pending.filter((i) => i.seq > m.ack);
      for (const input of this.pending) {
        const ctx = this.moveCtx(ws);
        mv = stepMovement(mv, input, TICK_SECONDS, ctx);
        stepWeapon(ws, input, TICK_SECONDS, mv.sprinting, ctx.canMove && mv.mantle < 0, this.liveMods());
      }
      const after = new THREE.Vector3(mv.pos.x, mv.pos.y, mv.pos.z);
      const err = before.distanceTo(after);
      if (!wasAlive && this.alive) {
        // Respawned: snap camera and face the server's yaw.
        this.correction.set(0, 0, 0);
        const sp = m.players.find((p) => p.id === this.myId);
        if (sp) { this.yaw = sp.yaw; this.pitch = 0; }
        if (this.mode === "oneshot" && sp?.level === 1 && this.phase === "playing") { this.hud.message('<span style="color:#fbbf24">Last life!</span>', 2.5); this.sfx.countdown(true); }
      } else if (err > 0.001 && err < 3) {
        this.correction.add(before.sub(after));
        this.lastCorrection = err;
      } else if (err >= 3) this.correction.set(0, 0, 0);
      this.move = mv;
      // Keep local trigger edge state so held buttons don't re-fire.
      ws.triggerHeld = this.weapon.triggerHeld;
      this.weapon = ws;
    }
    // Accuracy: a snapshot where I fired and also hit someone counts as a landed shot.
    let fired = 0, landed = false;
    for (const e of m.events) {
      if (e.e === "shot" && e.by === this.myId) fired++;
      else if (e.e === "hit" && e.by === this.myId && e.target !== this.myId) { landed = true; this.stats.damage = (this.stats.damage ?? 0) + e.dmg; }
    }
    if (fired) { this.stats.shots = (this.stats.shots ?? 0) + fired; if (landed) this.stats.hits = (this.stats.hits ?? 0) + 1; }
    for (const e of m.events) this.onEvent(e);
  }

  private moveCtx(ws: WeaponState) {
    return {
      boxes: this.map.boxes,
      pads: this.map.pads,
      zips: this.map.zips,
      speedMult: speedFor(this.mutator) * activeWeapon(ws).moveMult * this.liveMods().speedMult * (this.stun > 0 ? 0.55 : 1) * (this.mode === "infected" && this.teamOf(this.myId) === 1 ? 1.08 : 1) * (this.amJugg ? JUGG.speed : 1),
      ads: ws.ads > 0.5,
      canMove: this.alive && this.phase === "playing",
      grapple: this.gearSelf?.tactical.id === "grapple" && this.gearSelf.tactical.n > 0,
      gravityMult: gravityFor(this.mutator),
    };
  }

  private playerName(id: string) { return this.names.get(id) ?? id; }
  private teamOf(id: string) { return this.latest.find((p) => p.id === id)?.team ?? 0; }
  private colorFor(p: NetPlayer) {
    const meTeam = this.teamOf(this.myId);
    if (!MODES[this.mode].teams) return p.id === this.myId ? TEAM_COLORS[0]! : FFA_ENEMY;
    return p.team === meTeam ? TEAM_COLORS[0]! : TEAM_COLORS[1]!;
  }

  private onEvent(e: GameEvent) {
    const eye = this.eyePos();
    switch (e.e) {
      case "shot":
        if (e.src === "sentry") {
          this.tracer(e.from, e.to, 0x9be8ff);
          this.sfx.shot("smg", Math.hypot(e.from.x - eye.x, e.from.z - eye.z), this.pan(e.from));
          break;
        }
        if (e.by === this.myId) return;
        this.avatars.get(e.by)?.fire();
        this.tracer(e.from, e.to, 0xffe08a);
        this.sfx.shot(weapon(e.weapon).cls, Math.hypot(e.from.x - eye.x, e.from.z - eye.z), this.pan(e.from));
        break;
      case "hit":
        if (e.target !== this.myId) this.avatars.get(e.target)?.flinch();
        if (e.by === this.myId && e.target !== this.myId) {
          this.hud.hitmarker(e.kill, e.zone === "head");
          if (this.padActive && e.kill) this.pads.rumble(0.5, 0.3, 140);
          if (this.settings.damageNumbers !== false) this.damageNumber(e.target, e.dmg, e.zone === "head");
          this.sfx.hit(e.zone === "head");
        }
        if (e.target === this.myId) {
          const by = this.latest.find((p) => p.id === e.by);
          let ang: number | null = null;
          if (by && e.by !== this.myId) {
            const a = Math.atan2(-(by.pos.x - this.move.pos.x), -(by.pos.z - this.move.pos.z));
            ang = -(a - this.yaw);
          }
          this.hud.damage(ang);
          this.sfx.hurt();
          if (this.padActive) this.pads.rumble(Math.min(1, 0.35 + e.dmg / 120), 0.4, 180);
        }
        break;
      case "kill": {
        const color = (id: string) => (this.colorFor(this.latest.find((p) => p.id === id) ?? ({ team: 0, id } as NetPlayer)) === TEAM_COLORS[0] ? "ally" : "enemy");
        const tags = `${e.headshot ? ' <span class="tag">HEADSHOT</span>' : ""}${e.trick && this.mode === "slipstream" ? ' <span class="tag">x2</span>' : ""}`;
        this.hud.killfeed(`<b class="${color(e.killer)}">${esc(this.playerName(e.killer))}</b> <span class="weap">[${esc(sourceName(e.weapon))}]</span> <b class="${color(e.victim)}">${esc(this.playerName(e.victim))}</b>${tags}`);
        if (!this.anyKill && e.killer !== e.victim) {
          this.anyKill = true;
          if (e.killer === this.myId) announcer.say("firstblood");
        }
        if (e.killer === this.myId && e.victim !== this.myId) {
          const st = this.stats;
          st.kills++;
          if (e.headshot) st.headshots++;
          if (e.trick) st.trickKills = (st.trickKills ?? 0) + 1;
          if (e.weapon === "knife") st.knifeKills++;
          if (!(e.weapon in WEAPONS)) st.gearKills++;
          else st.byWeapon[e.weapon] = (st.byWeapon[e.weapon] ?? 0) + 1;
          st.bestStreak = Math.max(st.bestStreak, this.streak + 1);
        }
        if (e.victim === this.myId) this.stats.deaths++;
        if (e.victim === this.myId) { this.streak = 0; this.multi = 0; this.lastKiller = e.killer !== this.myId ? e.killer : null; }
        if (e.killer === this.myId && e.victim !== this.myId) this.onMyKill(e.victim, e.headshot);
        if (e.killer === this.myId && e.victim !== this.myId) {
          this.sfx.kill();
          const pts = this.mode === "slipstream" && e.trick ? "+200 STYLE KILL" : this.mode.includes("gungame") ? "NEXT GUN" : this.mode === "ffa" ? "+1" : this.mode === "oneshot" ? "+1 ROUND" : this.mode === "juggernaut" ? (this.amJugg ? "+1" : "KILL") : this.mode === "harvest" ? "+50" : this.mode === "infected" ? (this.teamOf(this.myId) === 1 ? "INFECTED +100" : "+50") : "+100";
          this.hud.popup(e.headshot ? `${pts} HEADSHOT` : pts);
        }
        if (e.killer !== e.victim && this.avatarsHas(e.killer)) this.lastKill = { killer: e.killer, victim: e.victim, tick: this.snaps[this.snaps.length - 1]?.tick ?? 0 };
        if (e.victim === this.myId && e.killer !== this.myId && this.settings.killcam !== false) this.startKillcam(e.killer);
        if (e.victim === this.myId) this.hud.killedBy(this.playerName(e.killer), sourceName(e.weapon), e.killer !== this.myId ? this.cards.get(e.killer) ?? "dawn" : null);
        break;
      }
      case "throw":
        if (e.by === this.myId) this.viewmodel.meleeSwing();
        else this.avatars.get(e.by)?.swing();
        this.sfx.swing();
        if (e.by === this.myId) this.hud.popup(GEAR[e.gear].name.toUpperCase());
        break;
      case "stun": {
        const d = Math.hypot(e.at.x - eye.x, e.at.y - eye.y, e.at.z - eye.z);
        this.explosion(e.at, 0xbfe6ff, 0.5);
        this.sfx.boom(d);
        if (d < 9) this.hud.flash(1 - d / 12);
        break;
      }
      case "boom":
        this.explosion(e.at, 0xff8a3d, e.size ?? 1);
        this.sfx.boom(Math.hypot(e.at.x - eye.x, e.at.z - eye.z));
        break;
      case "core":
        if (e.by === this.myId) { this.hud.popup(e.scored ? "CORE SECURED +100" : "CORE DENIED +50"); this.sfx.countdown(e.scored); }
        break;
      case "hook":
        if (e.by !== this.myId) this.ropes.attach(e.by, e.at);
        if (Math.hypot(e.at.x - this.move.pos.x, e.at.z - this.move.pos.z) < 30) this.sfx.hook(e.by === this.myId ? 1 : 0.4);
        break;
      case "mark":
        this.addMark(e.by, e.at, e.enemy);
        break;
      case "spray": {
        this.sprays.add(e.by, e.card, this.playerName(e.by), e.at, e.n);
        const d = Math.hypot(e.at.x - this.move.pos.x, e.at.z - this.move.pos.z);
        if (d < 25) this.sfx.spray(Math.max(0.15, 1 - d / 25));
        break;
      }
      case "say": {
        const ally = MODES[this.mode].teams && e.team === this.teamOf(this.myId);
        const who = `<b class="${ally || e.by === this.myId ? "ally" : "enemy"}">${esc(this.playerName(e.by))}</b>`;
        this.hud.killfeed(`${MODES[this.mode].teams ? '<span class="weap">[Team]</span> ' : ""}${who}: ${esc(QUICK_CHAT[e.line] ?? "")}`);
        this.sfx.ping(false);
        break;
      }
      case "melee":
        if (e.by !== this.myId) { this.sfx.swing(); this.avatars.get(e.by)?.swing(); }
        break;
      case "streak": {
        const def = STREAKS[e.kind];
        const mine = e.by === this.myId;
        const friendly = mine || (MODES[this.mode].teams && this.teamOf(e.by) === this.teamOf(this.myId));
        if (mine) this.hud.medal(def.name, "Scorestreak ready");
        else this.hud.message(`${friendly ? "Friendly" : "<span style=\"color:#f87171\">Enemy</span>"} ${esc(def.name)}${e.kind === "mortar" && !friendly ? " incoming! Move!" : ""}`, 2.5);
        this.hud.killfeed(`<b class="${friendly ? "ally" : "enemy"}">${esc(this.playerName(e.by))}</b> <span class="weap">called in ${esc(def.name)}</span>`);
        announcer.say(`${e.kind}${friendly ? "Friendly" : "Enemy"}` as "pulseFriendly");
        this.sfx.streak(friendly);
        break;
      }
      case "mortar":
        this.mortarMarker(e.at, e.in);
        break;
      case "zone":
        if (e.moved) { this.hud.message("Hotzone moved", 2); announcer.say("zoneMoved"); this.sfx.streak(true); }
        else if (e.team !== undefined) announcer.say(e.team === this.teamOf(this.myId) ? "zoneOurs" : "zoneLost");
        break;
      case "charge": {
        const mine = this.teamOf(this.myId), ours = e.team === mine;
        if (e.kind === "planted") { this.hud.medal(`Charge planted at ${e.site}`, ours ? "Defend it" : "Defuse it"); announcer.say(ours ? "chargeOurs" : "chargeTheirs"); this.sfx.countdown(true); }
        else if (e.kind === "defused") { this.hud.medal("Charge defused", ""); announcer.say(ours ? "defusedOurs" : "defusedTheirs"); this.sfx.streak(ours); }
        else { this.hud.medal(`Site ${e.site} destroyed`, ""); announcer.say(ours ? "blownOurs" : "blownTheirs"); }
        break;
      }
      case "pickup":
        if (e.by === this.myId) { this.hud.message(`Picked up ${esc(weapon(e.w).name)}`, 1.5); this.sfx.reload(); }
        break;
      case "flag": {
        const ours = e.team === this.teamOf(this.myId);
        if (e.team === -1) { this.hud.message(`${e.label} neutralized`, 1.5); announcer.say("flagNeutral"); }
        else { this.hud.message(`${ours ? "We captured" : "Enemy captured"} ${e.label}`, 2); announcer.say(ours ? "flagOurs" : "flagLost"); this.sfx.streak(ours); }
        break;
      }
      case "beacon": {
        // e.team owns the beacon: "ours" means our beacon.
        const ours = e.team === this.teamOf(this.myId), me = e.by === this.myId;
        const who = e.by ? (me ? "You" : esc(this.playerName(e.by))) : "";
        if (e.kind === "grab") { this.hud.message(ours ? `${who} took our beacon` : me ? "You have the beacon: get it home" : `${who} has their beacon`, 2.2); announcer.say(ours ? "beaconTaken" : "beaconGrabbed"); }
        else if (e.kind === "drop") this.hud.message(ours ? "Our beacon is down: touch it to send it home" : "Enemy beacon dropped", 2);
        else if (e.kind === "return" || e.kind === "reset") { this.hud.message(ours ? "Our beacon is home" : "Enemy beacon returned", 1.8); if (ours) announcer.say("beaconHome"); }
        else if (e.kind === "capture") {
          if (me) this.hud.medal("Beacon captured", `+${RELAY.captureScore}`);
          else this.hud.message(ours ? "They captured our beacon" : `${who} captured the beacon`, 2.4);
          announcer.say(ours ? "beaconLost" : "beaconScored");
          this.sfx.streak(!ours);
        }
        break;
      }
      case "msg":
        this.hud.killfeed(`<span class="weap">${esc(e.text)}</span>`);
        break;
      case "round": {
        const mine = this.latest?.find((p) => p.id === this.myId)?.team ?? 0;
        if (e.start) { this.hud.medal(`Round ${e.start}`, "Fight"); this.lastAliveSaid = false; this.sfx.streak(true); }
        else if (e.winner === null || e.winner === undefined) { this.hud.medal("Round drawn"); announcer.say("roundDraw"); }
        else if (e.winner === mine) { this.hud.medal("Round won", `${this.teamScore[mine as 0 | 1]} of ${this.limits.scoreLimit}`); announcer.say("roundWon"); this.sfx.streak(true); }
        else { this.hud.medal("Round lost"); announcer.say("roundLost"); this.sfx.streak(false); }
        break;
      }
    }
  }

  private onMyKill(victim: string, headshot: boolean) {
    const t = performance.now() / 1000;
    this.multi = t - this.lastKillAt < 4 ? this.multi + 1 : 1;
    this.lastKillAt = t;
    this.streak++;
    if (this.multi === 2) { this.hud.medal("Double Down"); announcer.say("double"); }
    else if (this.multi === 3) { this.hud.medal("Triple Threat"); announcer.say("triple"); }
    else if (this.multi >= 4) { this.hud.medal("Wipeout", `${this.multi} quick kills`); announcer.say("multi"); }
    else if (this.streak === 3 || this.streak === 5 || this.streak === 7 || this.streak === 10) {
      const name = { 3: "On a Roll", 5: "Heatwave", 7: "Untouchable", 10: "Legend" }[this.streak as 3 | 5 | 7 | 10];
      this.hud.medal(name, `${this.streak} kill streak`);
      announcer.say(this.streak >= 7 ? "streak7" : this.streak >= 5 ? "streak5" : "streak3");
    } else if (victim === this.lastKiller) { this.hud.medal("Payback"); announcer.say("revenge"); this.lastKiller = null; }
    else if (headshot && Math.random() < 0.35) announcer.say("headshot");
  }

  private infectedSeen = -1;

  /** Close to the end of the match: the music picks up. */
  tense(): boolean {
    const m = MODES[this.mode];
    if (this.phase !== "playing") return false;
    if (this.mode === "oneshot") return this.latest.filter((p) => p.level > 0).length <= 2 || (this.timeLeft > 0 && this.timeLeft <= 60);
    if (this.mode === "infected") return this.teamScore[0] <= 1 || (this.timeLeft > 0 && this.timeLeft <= 45);
    if (this.timeLeft > 0 && this.timeLeft <= 60) return true;
    const top = m.teams ? Math.max(...this.teamScore) : Math.max(0, ...this.latest.map((p) => (this.mode === "juggernaut" ? p.score : p.level)));
    return top >= this.limits.scoreLimit * 0.8;
  }

  /** Lead changes and match point, for the announcer. */
  private trackScore() {
    if (!MODES[this.mode].teams || this.phase !== "playing") return;
    const me = this.teamOf(this.myId) as 0 | 1;
    if (this.mode === "infected") {
      // Tell the player when they turn, and when they are the last one standing.
      if (me === 1 && this.infectedSeen !== 1) {
        this.hud.message(`<span style="color:#a3e635">${this.infectedSeen === 0 ? "You were infected." : "You start infected."}</span> Hunt the survivors!`, 3);
        if (this.infectedSeen === 0) announcer.say("lost");
      }
      if (me === 0 && this.teamScore[0] === 1 && !this.saidLastKill) { this.saidLastKill = true; this.hud.message("You are the last survivor!", 3); }
      this.infectedSeen = me;
      return;
    }
    const ours = this.teamScore[me], theirs = this.teamScore[(1 - me) as 0 | 1];
    const lead = Math.sign(ours - theirs);
    if (lead > 0 && this.lead <= 0 && ours > 0) announcer.say("lead");
    if (lead < 0 && this.lead > 0) announcer.say("lost");
    this.lead = lead;
    if (!this.saidLastKill && ours === this.limits.scoreLimit - 1) { this.saidLastKill = true; announcer.say("lastkill"); }
  }

  private chatOpen = false;
  private chatEl: HTMLDivElement | null = null;
  private lastSay = -9;

  /** Quick chat menu: T opens it, a number sends a line, T or Esc closes it. */
  private toggleChat(open = !this.chatOpen) {
    if (open && this.phase !== "playing") return;
    this.chatOpen = open;
    if (!this.chatEl) {
      this.chatEl = document.createElement("div");
      this.chatEl.id = "quickchat";
      this.chatEl.innerHTML = `<b>Quick chat</b>${QUICK_CHAT.map((l, i) => `<button data-line="${i}"><kbd>${i + 1}</kbd>${esc(l)}</button>`).join("")}`;
      this.chatEl.addEventListener("pointerdown", (ev) => {
        const b = (ev.target as HTMLElement).closest("button");
        if (b) { ev.preventDefault(); ev.stopPropagation(); this.say(Number(b.dataset.line)); }
      });
      this.hud.root.appendChild(this.chatEl);
    }
    this.chatEl.classList.toggle("open", open);
  }

  private say(line: number) {
    this.toggleChat(false);
    const now = performance.now() / 1000;
    if (now - this.lastSay < 1.5) return;
    this.lastSay = now;
    this.conn.send({ t: "say", line });
  }

  private marks: { el: HTMLDivElement; dist: HTMLSpanElement; pos: THREE.Vector3; t: number; life: number; enemy: boolean }[] = [];
  private lastPing = -9;

  /** Ping what is under the crosshair: an enemy in sight if there is one, otherwise the spot you are looking at. */
  private course: Course | null = null;
  /** Parkour: back to the start with a fresh clock. */
  private restartRun() {
    if (!this.course || this.phase !== "playing") return;
    this.conn.send({ t: "restart" });
    this.course.reset();
    this.yaw = this.course.startYaw;
    this.pitch = 0;
  }
  private updateCourse(dt: number) {
    const c = this.course;
    if (!c) return;
    const now = performance.now();
    if (this.phase === "playing" && this.alive) {
      const prevBest = c.best;
      const r = c.update(this.move.pos, now, dt);
      if (r === "ring") this.sfx.countdown(false);
      if (r === "finish" && c.finished !== null) {
        const best = c.isBest(prevBest);
        this.hud.medal(best ? "New best!" : "Course complete", `${fmtTime(c.finished)}${!best && prevBest ? ` · best ${fmtTime(prevBest)}` : ""}`);
        this.sfx.streak(true);
        if (best) announcer.say("lead");
        this.conn.send({ t: "trial", ms: Math.round(c.finished) });
      }
    }
    const pb = c.best;
    const status = c.finished !== null ? `<span style="color:#4ade80">FINISHED</span> &middot; R to run again` : `Ring ${Math.min(c.next, c.rings)}/${c.rings}${c.hasGhost ? " &middot; race your ghost" : ""}`;
    const hint = c.hint;
    this.hud.zone(`<b>PARKOUR</b> ${fmtTime(c.elapsed(now))} &middot; ${status}${pb ? ` &middot; Best ${fmtTime(pb)}` : ""}${hint ? `<div class="hint">${esc(hint)}</div>` : ""}`, c.finished !== null ? "ally" : "");
  }
  private sprays = new Sprays();
  private decals!: Decals;
  private ropes = new Ropes();
  private lastSpray = -99;
  /** Tag the wall you're looking at with your calling card emblem. */
  spray() {
    if (!this.alive || this.phase !== "playing" || this.killcam || this.chatOpen) return;
    const now = performance.now() / 1000;
    if (now - this.lastSpray < SPRAY.cooldown) { this.hud.message(`Spray ready in ${Math.ceil(SPRAY.cooldown - (now - this.lastSpray))}`, 1); return; }
    const eye = { x: this.move.pos.x, y: this.move.pos.y + eyeHeight(this.move), z: this.move.pos.z };
    if (!sprayHit(eye, lookDir(this.yaw, this.pitch), this.map.boxes)) { this.hud.message("Get closer to a wall to spray", 1); return; }
    this.lastSpray = now;
    this.conn.send({ t: "spray" });
  }

  /** The dropped gun I'm standing over, if any. */
  private dropHere() {
    if (!this.alive || this.phase !== "playing" || this.killcam) return null;
    return nearestDrop(this.world?.drops ?? [], this.move.pos);
  }

  private lastPickup = 0;
  pickup() {
    const now = performance.now() / 1000;
    if (!this.dropHere() || this.chatOpen || now - this.lastPickup < 0.4) return;
    this.lastPickup = now;
    this.conn.send({ t: "pickup" });
  }

  private nadeEl = document.getElementById("nade-warn");
  private nadeHtml = "";
  /**
   * Live explosives within their blast radius: a red icon around the crosshair points at each,
   * nearer to the centre the closer it is. Your own team's count too (except in modes without teams).
   */
  private updateNadeWarning() {
    if (!this.nadeEl) return;
    const out: string[] = [];
    if (this.alive && this.phase === "playing") {
      for (const g of this.world?.gear ?? []) {
        const def = GEAR[g.g];
        if (!def.blast || (def.trap && !g.armed)) continue;
        const dx = g.p[0] - this.move.pos.x, dz = g.p[2] - this.move.pos.z, dy = g.p[1] - this.move.pos.y;
        const d = Math.hypot(dx, dy, dz);
        if (d > def.blast.radius + 1) continue;
        // Angle on screen: 0 = straight ahead, clockwise.
        const fwd = -dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw), right = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
        const a = Math.atan2(right, fwd);
        const r = 70 + (d / (def.blast.radius + 1)) * 60;
        out.push(`<i style="transform:translate(${(Math.sin(a) * r).toFixed(0)}px,${(-Math.cos(a) * r).toFixed(0)}px)"><b style="transform:rotate(${a.toFixed(2)}rad)"></b>!</i>`);
      }
    }
    const html = out.slice(0, 4).join("");
    if (html !== this.nadeHtml) { this.nadeHtml = html; this.nadeEl.innerHTML = html; }
  }

  private nextBeep = 0;
  /** The charge beeps faster as the fuse runs down; you hear it within 40 m. */
  private beepCharge() {
    const bomb = this.world?.breach?.bomb;
    const now = performance.now() / 1000;
    if (!bomb || this.phase !== "playing") { this.nextBeep = 0; return; }
    if (now < this.nextBeep) return;
    this.nextBeep = now + Math.max(0.15, Math.min(1, bomb.left / 30));
    const d = Math.hypot(bomb.x - this.move.pos.x, bomb.z - this.move.pos.z);
    if (d < 40) this.sfx.beep(Math.max(0.15, 1 - d / 40));
  }

  private padUse = false;
  private touchUse = false;
  private actSent = false;

  /** Breach: what holding use would do where I stand, if anything. */
  private breachAction(): "plant" | "defuse" | null {
    const b = this.world?.breach;
    if (!b || !this.alive || this.phase !== "playing" || this.killcam) return null;
    const pos = this.move.pos, mine = this.teamOf(this.myId);
    if (!b.bomb && mine === b.attack && pos.y < 3 && siteAt(b.sites, pos.x, pos.z)) return "plant";
    if (b.bomb && mine !== b.attack && Math.hypot(b.bomb.x - pos.x, b.bomb.z - pos.z) < BREACH.defuseReach && Math.abs(b.bomb.y - pos.y) < 1.5) return "defuse";
    return null;
  }

  /** Breach: hold use (E, D-pad down, or press the prompt) to plant or defuse. */
  private updateBreachPrompt(el: HTMLElement) {
    const kind = this.breachAction();
    const held = !this.chatOpen && (this.keymap.held("use", this.keys) || this.padUse || this.touchUse);
    const want = !!kind && held;
    if (want !== this.actSent) { this.actSent = want; this.conn.send({ t: "act", on: want }); }
    el.hidden = !kind;
    if (!kind) return;
    const t = this.world?.breach?.act?.find((a) => a.id === this.myId)?.t ?? 0;
    const key = this.padActive ? "▼" : this.touch ? "Hold" : keyName(this.keymap.key("use"));
    const html = `<kbd>${esc(key)}</kbd>${want ? (kind === "plant" ? "Planting" : "Defusing") : `Hold to ${kind}`}<div class="act"><i style="width:${Math.round(t * 100)}%"></i></div>`;
    if (el.innerHTML !== html) el.innerHTML = html;
    el.onpointerdown = () => { this.touchUse = true; };
    el.onpointerup = el.onpointerleave = el.onpointercancel = () => { this.touchUse = false; };
  }

  /** "E  Swap for Sable 14" when standing over a gun. */
  private updateUsePrompt() {
    const el = document.getElementById("use-prompt");
    if (!el) return;
    if (this.mode === "breach") { this.updateBreachPrompt(el); this.beepCharge(); return; }
    const d = this.dropHere();
    const held = this.weapon.loadout[this.weapon.slot];
    const can = d && held && weapon(held).cls !== "melee";
    el.hidden = !can;
    if (!can) return;
    const key = this.padActive ? "▼" : this.touch ? "Tap" : keyName(this.keymap.key("use"));
    const text = d.w === held ? `Take ammo` : `Swap for ${esc(weapon(d.w).name)}`;
    const html = `<kbd>${esc(key)}</kbd>${text}`;
    if (el.innerHTML !== html) el.innerHTML = html;
    el.onclick = () => this.pickup();
  }

  private ping() {
    if (!MODES[this.mode].teams || !this.alive || this.phase !== "playing" || this.killcam) return;
    const now = performance.now() / 1000;
    if (now - this.lastPing < 1) return;
    const eye = this.camera.position;
    const look = lookDir(this.yaw, this.pitch);
    const me = this.teamOf(this.myId);
    let best: { at: [number, number, number]; ang: number } | null = null;
    for (const p of this.latest) {
      if (!p.alive || p.id === this.myId || p.team === me) continue;
      const c = new THREE.Vector3(p.pos.x, p.pos.y + 1.1, p.pos.z);
      const d = c.distanceTo(eye);
      if (d > 90) continue;
      const to = c.clone().sub(eye).normalize();
      const ang = Math.acos(Math.max(-1, Math.min(1, to.x * look.x + to.y * look.y + to.z * look.z)));
      if (ang > Math.max(0.05, 1.2 / d) || (best && ang > best.ang)) continue;
      if (rayWorld({ x: eye.x, y: eye.y, z: eye.z }, { x: to.x, y: to.y, z: to.z }, this.map.boxes, d) < d - 0.6) continue;
      best = { at: [p.pos.x, p.pos.y + 1.1, p.pos.z], ang };
    }
    let at = best?.at;
    if (!at) {
      const d = rayWorld({ x: eye.x, y: eye.y, z: eye.z }, look, this.map.boxes, 120);
      if (d >= 120) return;
      at = [eye.x + look.x * (d - 0.2), eye.y + look.y * (d - 0.2), eye.z + look.z * (d - 0.2)];
    }
    this.lastPing = now;
    this.conn.send({ t: "mark", at, enemy: !!best });
  }

  /** Show a teammate's ping as a marker that sticks to the world and to the edge of the screen. */
  private addMark(by: string, at: { x: number; y: number; z: number }, enemy: boolean) {
    if (this.marks.length >= 6) this.marks.shift()!.el.remove();
    const el = document.createElement("div");
    el.className = `mark${enemy ? " enemy" : ""}`;
    const label = document.createElement("b");
    label.textContent = by === this.myId ? (enemy ? "ENEMY" : "PING") : `${this.playerName(by)}${enemy ? ": ENEMY" : ""}`;
    const dist = document.createElement("span");
    el.append(document.createElement("i"), label, dist);
    this.dmgLayer.appendChild(el);
    this.marks.push({ el, dist, pos: new THREE.Vector3(at.x, at.y, at.z), t: 0, life: enemy ? 4 : 7, enemy });
    this.sfx.ping(enemy);
  }

  private updateMarks(dt: number) {
    const eye = this.camera.position;
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]!;
      m.t += dt;
      if (m.t > m.life) { m.el.remove(); this.marks.splice(i, 1); continue; }
      const sp = m.pos.clone().project(this.camera);
      let x = sp.x, y = sp.y;
      // Behind the camera: flip so the marker sits on the edge you need to turn towards.
      if (sp.z > 1) { x = -x; y = -1; }
      const edge = 0.92;
      const k = Math.max(Math.abs(x) / edge, Math.abs(y) / edge, 1);
      x /= k; y /= k;
      m.el.style.left = `${((x + 1) / 2) * innerWidth}px`;
      m.el.style.top = `${((1 - y) / 2) * innerHeight}px`;
      m.el.style.opacity = String(Math.min(1, (m.life - m.t) / 0.6));
      m.dist.textContent = `${Math.round(m.pos.distanceTo(eye))}m`;
    }
  }

  /** Marks for the radar. */
  private radarMarks() {
    const out = this.marks.map((m) => ({ x: m.pos.x, z: m.pos.z, enemy: m.enemy }));
    // Parkour: the next ring shows like a ping.
    const ring = this.course && this.course.finished === null ? this.course.nextRing : null;
    if (ring) out.push({ x: ring.x, z: ring.z, enemy: false });
    // Relay: both beacons always show, in the colour of the team that owns them.
    const myTeam = this.teamOf(this.myId);
    for (const b of this.world?.beacons ?? []) out.push({ x: b.p[0], z: b.p[2], enemy: b.team !== myTeam });
    return out;
  }

  /** Names over teammates, and over an enemy under your crosshair. */
  private dmgNums: { el: HTMLDivElement; pos: THREE.Vector3; t: number }[] = [];
  private dmgLayer = document.getElementById("dmgnums")!;

  /** Floating number over the player you hit; stacks rise a little so bursts stay readable. */
  private damageNumber(target: string, dmg: number, head: boolean) {
    const p = this.latest.find((q) => q.id === target);
    if (!p || dmg <= 0) return;
    if (this.dmgNums.length > 12) this.dmgNums.shift()!.el.remove();
    const el = document.createElement("div");
    el.textContent = String(dmg);
    if (head) el.className = "head";
    this.dmgLayer.appendChild(el);
    const jitter = (Math.random() - 0.5) * 0.5;
    this.dmgNums.push({ el, pos: new THREE.Vector3(p.pos.x + jitter, p.pos.y + 1.45, p.pos.z + jitter), t: 0 });
  }

  private updateDamageNumbers(dt: number) {
    for (let i = this.dmgNums.length - 1; i >= 0; i--) {
      const n = this.dmgNums[i]!;
      n.t += dt;
      n.pos.y += dt * 0.8;
      const sp = n.pos.clone().project(this.camera);
      if (n.t > 0.9 || sp.z > 1) { n.el.remove(); this.dmgNums.splice(i, 1); continue; }
      n.el.style.left = `${((sp.x + 1) / 2) * innerWidth}px`;
      n.el.style.top = `${((1 - sp.y) / 2) * innerHeight}px`;
      n.el.style.opacity = String(Math.min(1, (0.9 - n.t) / 0.3));
    }
  }

  private nameplates() {
    const seen = new Set<string>();
    const eye = this.camera.position;
    const look = lookDir(this.yaw, this.pitch);
    const meTeam = this.teamOf(this.myId);
    const teams = MODES[this.mode].teams;
    for (const p of this.latest) {
      if (p.id === this.myId || !p.alive) continue;
      const head = new THREE.Vector3(p.pos.x, p.pos.y + 2.05, p.pos.z);
      const d = head.distanceTo(eye);
      const ally = teams && p.team === meTeam;
      const jugg = this.mode === "juggernaut" && p.level === 1;
      let show = ally && d < 70;
      if (jugg && d < 90) show = rayWorld({ x: eye.x, y: eye.y, z: eye.z }, head.clone().sub(eye).normalize(), this.map.boxes, d) >= d - 0.6;
      else if (!ally && d < 80) {
        const to = head.clone().sub(eye).normalize();
        const ang = Math.acos(Math.max(-1, Math.min(1, to.x * look.x + to.y * look.y + to.z * look.z)));
        show = ang < Math.max(0.025, 0.6 / d) && rayWorld({ x: eye.x, y: eye.y, z: eye.z }, { x: to.x, y: to.y, z: to.z }, this.map.boxes, d) >= d - 0.6;
      }
      if (!show) continue;
      const sp = head.clone().project(this.camera);
      if (sp.z > 1 || Math.abs(sp.x) > 1.1 || Math.abs(sp.y) > 1.1) continue;
      seen.add(p.id);
      let el = this.plateEls.get(p.id);
      if (!el) { el = document.createElement("div"); this.plates.appendChild(el); this.plateEls.set(p.id, el); }
      el.className = jugg ? "enemy jugg" : ally ? "" : "enemy";
      el.textContent = jugg ? `★ ${this.playerName(p.id)}` : this.playerName(p.id);
      el.style.left = `${((sp.x + 1) / 2) * innerWidth}px`;
      el.style.top = `${((1 - sp.y) / 2) * innerHeight}px`;
    }
    for (const [id, el] of this.plateEls) if (!seen.has(id)) { el.remove(); this.plateEls.delete(id); }
  }

  private pan(p: Vec3) {
    const dx = p.x - this.move.pos.x, dz = p.z - this.move.pos.z;
    const right = { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) };
    const d = Math.hypot(dx, dz) || 1;
    return Math.max(-1, Math.min(1, (dx * right.x + dz * right.z) / d));
  }

  // ------------------------------------------------------------- effects

  /** True if the shot passes through someone before reaching distance d (no bullet hole behind them). */
  private rayNearPlayer(o: Vec3, dir: Vec3, d: number) {
    const h = Math.hypot(dir.x, dir.z) || 1e-6;
    for (const p of this.latest) {
      if (p.id === this.myId || !p.alive) continue;
      const t = ((p.pos.x - o.x) * dir.x + (p.pos.z - o.z) * dir.z) / (h * h);
      if (t <= 0 || t >= d) continue;
      const y = o.y + dir.y * t;
      if (Math.hypot(o.x + dir.x * t - p.pos.x, o.z + dir.z * t - p.pos.z) < 0.6 && y > p.pos.y - 0.1 && y < p.pos.y + 2) return true;
    }
    return false;
  }

  private tracer(from: Vec3, to: Vec3, color: number) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(from.x, from.y - 0.1, from.z), new THREE.Vector3(to.x, to.y, to.z)]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.fx.push({ obj: line, life: 0.12, max: 0.12, update: (t) => { mat.opacity = t * 0.9; } });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: 0xfff1b5, transparent: true }));
    spark.position.set(to.x, to.y, to.z);
    this.scene.add(spark);
    this.fx.push({ obj: spark, life: 0.2, max: 0.2, update: (t) => { (spark.material as THREE.MeshBasicMaterial).opacity = t; spark.scale.setScalar(1 + (1 - t) * 2); } });
  }

  /** Red ring on the ground where a mortar shell will land, with an incoming whistle. */
  private mortarMarker(at: Vec3, inSec: number) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(STREAKS.mortar.radius * 0.85, STREAKS.mortar.radius, 40), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, 0.06, at.z);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.25, depthWrite: false }));
    fill.position.z = 0.001;
    ring.add(fill);
    this.scene.add(ring);
    this.fx.push({ obj: ring, life: inSec, max: inSec, update: (t) => {
      fill.scale.setScalar(STREAKS.mortar.radius * 0.85 * (1 - t));
      ringMat.opacity = 0.5 + Math.sin(performance.now() / 70) * 0.3;
    } });
    const d = Math.hypot(at.x - this.move.pos.x, at.z - this.move.pos.z);
    if (d < 40) setTimeout(() => this.sfx.whistle(d), Math.max(0, (inSec - 0.9) * 1000));
  }

  private explosion(at: Vec3, color = 0xff8a3d, size = 1) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat);
    ball.position.set(at.x, at.y, at.z);
    const light = this.lightPool.length ? this.lightPool[this.nextLight++ % this.lightPool.length]! : null;
    light?.position.set(at.x, at.y + 0.5, at.z);
    this.scene.add(ball);
    this.fx.push({ obj: ball, life: 0.6, max: 0.6, update: (t) => { ball.scale.setScalar((0.5 + (1 - t) * 4) * size); mat.opacity = t; if (light) light.intensity = 30 * t; } });
  }

  // ------------------------------------------------------------- loop

  private eyePos(): Vec3 {
    return { x: this.move.pos.x, y: this.move.pos.y + eyeHeight(this.move), z: this.move.pos.z };
  }

  private tickLocal() {
    const input = this.sampleInput();
    const ctx = this.moveCtx(this.weapon);
    const wasGrounded = this.move.grounded;
    const wasZip = this.move.zip >= 0;
    const wasMantling = this.move.mantle >= 0;
    const fallSpeed = -this.move.vel.y;
    this.move = stepMovement(this.move, input, TICK_SECONDS, ctx);
    const reloadingBefore = this.weapon.reload > 0;
    const res = stepWeapon(this.weapon, input, TICK_SECONDS, this.move.sprinting, ctx.canMove && this.move.mantle < 0, this.liveMods());
    if (!reloadingBefore && this.weapon.reload > 0) this.reloadTotal = this.weapon.reload + TICK_SECONDS;
    if (!wasGrounded && this.move.grounded && fallSpeed > 3) {
      const impact = Math.min(1, (fallSpeed - 3) / 9);
      this.viewmodel.land(impact);
      this.camLandV -= impact * 1.6;
    }
    if (!reloadingBefore && this.weapon.reload > 0 && performance.now() - this.lastAmmoReload > 500) { this.sfx.reload(); this.lastAmmoReload = performance.now(); }
    if (!wasZip && this.move.zip >= 0) this.sfx.zip();
    if (wasZip && this.move.zip < 0) this.sfx.mantle();
    if (wasGrounded && !this.move.grounded && this.move.vel.y > 0 && this.move.zip < 0) {
      if (this.move.vel.y > jumpVelocity() * 1.3) this.sfx.launch();
      else this.sfx.jump();
    }
    if (this.move.slide > 0 && !this.wasSliding) this.sfx.slide();
    if (this.move.mantle >= 0 && !wasMantling) this.sfx.mantle();
    this.wasSliding = this.move.slide > 0;
    this.wasGrounded = this.move.grounded;

    if (res.shots > 0) {
      const w = activeWeapon(this.weapon);
      const eye = this.eyePos();
      const moving = Math.hypot(this.move.vel.x, this.move.vel.z) > 1;
      for (const idx of res.shotIndices) {
        this.viewmodel.fire();
        if (this.padActive) this.pads.rumble(w.cls === "sniper" || w.cls === "shotgun" ? 0.55 : 0.12, w.cls === "sniper" || w.cls === "shotgun" ? 0.35 : 0.25, w.cls === "sniper" || w.cls === "shotgun" ? 120 : 45);
        this.sfx.shot(w.cls);
        const [dy, dp] = spreadOffset(w, this.weapon.ads, input.seq * 16 + idx, 0, moving, this.mods.hipSpreadMult);
        const dir = lookDir(input.yaw + dy, input.pitch + dp);
        const d = rayWorld(eye, dir, this.map.boxes, 250);
        const muzzle = { x: eye.x + dir.x * 0.6 + Math.cos(this.yaw) * 0.15 * (1 - this.weapon.ads), y: eye.y - 0.1, z: eye.z + dir.z * 0.6 - Math.sin(this.yaw) * 0.15 * (1 - this.weapon.ads) };
        this.tracer(muzzle, { x: eye.x + dir.x * d, y: eye.y + dir.y * d, z: eye.z + dir.z * d }, 0xfff3c4);
        if (d < 250 && !this.rayNearPlayer(eye, dir, d)) this.decals.add({ x: eye.x + dir.x * d, y: eye.y + dir.y * d, z: eye.z + dir.z * d });
        const [side, up] = recoilFor(w, idx);
        this.pitch = Math.min(1.5, this.pitch + up * (1 - this.weapon.ads * 0.35) * this.mods.recoilMult);
        this.yaw += side * (1 - this.weapon.ads * 0.35) * this.mods.recoilMult;
      }
    }
    if (res.melee) { this.viewmodel.meleeSwing(); this.sfx.swing(); }
    this.pending.push(input);
    if (this.pending.length > 120) this.pending.shift();
    this.conn.send({ t: "inputs", inputs: [input] });
  }

  private frame(now: number) {
    if (!this.running) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 1e-4)) * 0.05;
    this.acc += dt;
    this.pollTouch();
    this.pollPad(dt);
    const dpr = this.dynRes.update(dt);
    if (dpr !== null) this.renderer.setPixelRatio(dpr);
    while (this.acc >= TICK_SECONDS) {
      if (this.phase === "playing" || this.phase === "countdown") this.tickLocal();
      this.acc -= TICK_SECONDS;
    }
    this.render(dt);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private render(dt: number) {
    // Correction smoothing.
    this.correction.multiplyScalar(Math.exp(-dt * 12));
    const targetEye = eyeHeight(this.move);
    this.eyeSmooth += (targetEye - this.eyeSmooth) * Math.min(1, dt * 14);
    const speed = Math.hypot(this.move.vel.x, this.move.vel.z);
    if (this.move.grounded && this.move.slide <= 0) this.bob += dt * speed * 1.6;
    const bobY = this.move.grounded && this.move.slide <= 0 ? Math.abs(Math.sin(this.bob)) * 0.04 * Math.min(speed / 7, 1.3) * (1 - this.weapon.ads) : 0;
    this.tilt += ((this.move.slide > 0 ? -0.06 : 0) - this.tilt) * Math.min(1, dt * 10);
    this.camLandV += (-this.camLandY * 140 - this.camLandV * 16) * dt;
    this.camLandY += this.camLandV * dt;
    this.camera.position.set(
      this.move.pos.x + this.correction.x,
      this.move.pos.y + this.eyeSmooth + this.correction.y + bobY + this.camLandY * 0.12,
      this.move.pos.z + this.correction.z,
    );
    // Mantle and vault: dip the view toward the ledge, roll a little on vaults.
    const mt = this.move.mantle >= 0 ? Math.sin(Math.PI * Math.min(this.move.mantle, 1)) : 0;
    const vaulting = this.move.mantle >= 0 && this.move.vaultPeak > -1e5;
    this.camera.rotation.set(this.pitch - mt * (vaulting ? 0.06 : 0.16), this.yaw, this.tilt + mt * (vaulting ? 0.07 : 0.03));
    const w = activeWeapon(this.weapon);
    const zoom = 1 + (w.zoom - 1) * this.weapon.ads;
    const sprintFov = this.move.sprinting ? (this.move.tac > 0 ? 8 : 4) : this.move.slide > 0 ? 6 : 0;
    const fov = (this.settings.fov + sprintFov) / zoom;
    // settings.fov is horizontal; convert to vertical.
    const vfov = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / this.camera.aspect) * 180) / Math.PI;
    if (Math.abs(this.camera.fov - vfov) > 0.01) { this.camera.fov += (vfov - this.camera.fov) * Math.min(1, dt * 20); this.camera.updateProjectionMatrix(); }

    this.particles?.update(dt);
    this.updateStorm(dt);
    const kc = this.killcam;
    if (kc && ((this.alive && !kc.final) || kc.t >= kc.end)) this.stopKillcam();
    if (this.killcam) {
      const k = this.killcam;
      // The final killcam drops to slow motion for the killing shot.
      k.t += dt * TICK_RATE * (k.slowFrom !== undefined && k.t >= k.slowFrom ? 0.35 : 1);
      this.renderRemotes(dt, k.t, true);
      const kp = this.sampleAt(k.killer, k.t);
      const kav = this.avatars.get(k.killer);
      if (kav) kav.root.visible = false;
      if (kp) {
        this.camera.position.set(kp.pos.x, kp.pos.y + (kp.crouch || kp.slide ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight), kp.pos.z);
        this.camera.rotation.set(kp.pitch, kp.yaw, 0);
      }
    } else {
      this.renderRemotes(dt);
      this.updateSpectate();
      this.checkLastAlive();
    }
    this.worldFx.update(this.world, dt);
    this.sprays.update(dt);
    // My own rope follows my predicted hook; everyone else's comes from events.
    if (this.move.hook) this.ropes.attach(this.myId, this.move.hook);
    else this.ropes.detach(this.myId);
    this.ropes.update(dt, (id) => {
      if (id === this.myId) {
        if (!this.move.hook) return null;
        const c = this.camera.position, rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
        return { x: c.x + rx * 0.3, y: c.y - 0.35, z: c.z + rz * 0.3 };
      }
      const av = this.avatars.get(id);
      return av && av.root.visible ? { x: av.root.position.x, y: av.root.position.y + 1.3, z: av.root.position.z } : null;
    });
    this.updateCourse(dt);
    this.updateDamageNumbers(dt);
    this.updateMarks(dt);
    this.tips.update(dt, this.phase === "playing" && this.alive && !this.killcam);

    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]!;
      f.life -= dt;
      f.update?.(Math.max(0, f.life / f.max));
      if (f.life <= 0) { this.scene.remove(f.obj); this.fx.splice(i, 1); }
    }

    const kcp = this.killcam ? this.sampleAt(this.killcam.killer, this.killcam.t) : this.spectating ? this.sampleAt(this.spectating, this.renderTick()) : null;
    const scoped = (w.cls === "sniper" || w.cls === "dmr") && this.weapon.ads > 0.95 && this.alive;
    if (kcp) this.viewmodel.setWeapon(kcp.weapon);
    else this.viewmodel.setWeapon(w.id, this.settings.camos?.[w.id]);
    tickCamo(dt);
    // Per-frame look change, normalised to 60 fps so sway feels the same at any frame rate.
    const norm = 1 / 60 / Math.max(dt, 1 / 240);
    let dYaw = this.yaw - this.prevYaw;
    if (dYaw > Math.PI) dYaw -= Math.PI * 2;
    if (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const lookYaw = dYaw * norm, lookPitch = (this.pitch - this.prevPitch) * norm;
    this.prevYaw = this.yaw;
    this.prevPitch = this.pitch;
    const lateral = this.move.vel.x * Math.cos(this.yaw) - this.move.vel.z * Math.sin(this.yaw);
    this.viewmodel.update(dt, {
      ads: this.weapon.ads, bob: this.bob, speed, sprinting: this.move.sprinting, swapT: this.weapon.swap, mantle: mt,
      reload: this.weapon.reload > 0 ? Math.min(1, 1 - this.weapon.reload / this.reloadTotal) : -1,
      lookYaw, lookPitch, lateral, grounded: this.move.grounded, firing: this.weapon.sinceShot < 0.3,
    });
    this.viewmodel.root.visible = (this.alive && !scoped) || !!kcp;
    // A replay shows someone else's eyes: hide my own health, gun and gear readouts.
    if (this.hud.root.classList.contains("replay") !== !!this.killcam) this.hud.root.classList.toggle("replay", !!this.killcam);
    if (kcp) this.viewmodel.update(0, { ads: kcp.ads ? 1 : 0, bob: 0, speed: 0, reload: -1, sprinting: false, swapT: 0 });

    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.vmScene, this.vmCamera);

    // HUD
    const me = this.latest.find((p) => p.id === this.myId);
    const leader = [...this.latest].sort((a, b) => (this.mode === "juggernaut" ? b.score - a.score : b.level - a.level))[0];
    this.hud.vitals(this.alive ? this.hp : 0, this.weapon);
    this.hud.gear(this.gearSelf, this.stun);
    if (this.touch && this.gearSelf) this.touch.setCounts(this.gearSelf.lethal.n, this.gearSelf.tactical.n);
    const myTeam = this.teamOf(this.myId);
    const pulse = (this.world?.pulses ?? []).some((p) => (MODES[this.mode].teams ? p.team === myTeam : p.owner === this.myId));
    const zone = this.world?.zone ?? null;
    this.radar.draw({ x: this.move.pos.x, z: this.move.pos.z, yaw: this.yaw }, this.latest, this.myId, myTeam, MODES[this.mode].teams, pulse, zone, this.world?.cores ?? [], [...this.radarMarks(), ...(this.world?.breach?.bomb && Math.sin(performance.now() / 120) > 0 ? [{ x: this.world.breach.bomb.x, z: this.world.breach.bomb.z, enemy: true }] : [])], this.world?.sentries ?? [], this.world?.flags ?? (this.world?.breach?.sites.map((s) => ({ ...s, owner: -1, contested: false })) ?? []));
    if (zone) {
      const inZone = Math.hypot(this.move.pos.x - zone.x, this.move.pos.z - zone.z) < zone.r;
      const state = zone.owner === 2 ? "Contested" : zone.owner === -1 ? "Neutral" : zone.owner === myTeam ? "Held by your team" : "Enemy holds it";
      const m = Math.floor(zone.next / 60), sec = Math.floor(zone.next % 60);
      this.hud.zone(`<b>HOTZONE</b> ${state}${inZone ? " &middot; <span style=\"color:#facc15\">YOU'RE IN</span>" : ""} &middot; moves in ${m}:${String(sec).padStart(2, "0")}`, zone.owner === -1 ? "" : zone.owner === 2 ? "contested" : zone.owner === myTeam ? "ally" : "enemy");
    } else if (this.world?.breach) {
      const b = this.world.breach, attacking = b.attack === myTeam;
      if (b.bomb) {
        const sec = Math.ceil(b.bomb.left);
        this.hud.zone(`<b>BREACH</b> Charge planted at <b>${b.bomb.site}</b> &middot; ${attacking ? "Defend it" : "Defuse it"} &middot; <span style="color:#f87171">${sec}s</span>`, attacking ? "ally" : "enemy");
      } else this.hud.zone(`<b>BREACH</b> ${attacking ? "Attack &middot; plant the charge at <b>A</b> or <b>B</b>" : "Defend &middot; keep them off <b>A</b> and <b>B</b>"}`, "");
    } else if (this.world?.flags) {
      // One chip per point; the one I'm standing on is outlined.
      const chips = this.world.flags.map((f) => {
        const on = Math.hypot(this.move.pos.x - f.x, this.move.pos.z - f.z) < f.r;
        const cls = f.contested ? "contested" : f.owner === -1 ? "" : f.owner === myTeam ? "ally" : "enemy";
        const pct = Math.round(Math.abs(f.prog) * 100);
        const pushing = f.prog === 0 ? "" : (f.prog > 0 ? 0 : 1) === myTeam ? "ally" : "enemy";
        return `<span class="flag ${cls}${on ? " on" : ""}">${f.label}${pct > 0 && pct < 100 ? `<i class="${pushing}" style="width:${pct}%"></i>` : ""}</span>`;
      }).join("");
      const mine = this.world.flags.filter((f) => f.owner === myTeam).length, theirs = this.world.flags.filter((f) => f.owner !== -1 && f.owner !== myTeam).length;
      this.hud.zone(`<b>STRONGHOLDS</b> ${chips} &middot; +${mine}/s vs +${theirs}/s`, "");
    } else if (this.world?.beacons) {
      const state = (b: NonNullable<WorldState["beacons"]>[number]) =>
        b.carrier ? (b.carrier === this.myId ? "<span style=\"color:#facc15\">YOU HAVE IT</span>" : `carried by ${esc(this.playerName(b.carrier))}`)
          : b.dropped > 0 ? `dropped &middot; home in ${Math.ceil(b.dropped)}s` : "home";
      const own = this.world.beacons.find((b) => b.team === myTeam), enemy = this.world.beacons.find((b) => b.team !== myTeam);
      if (own && enemy) this.hud.zone(`<b>RELAY</b> <b style="color:${PAL.ally}">Ours</b> ${state(own)} &middot; <b style="color:${PAL.enemy}">Theirs</b> ${state(enemy)}`, own.carrier ? "enemy" : enemy.carrier ? "ally" : "");
    } else if (!this.course) this.hud.zone("", "");
    this.updateUsePrompt();
    this.updateNadeWarning();
    this.ownFootsteps(dt);
    const next = this.mode === "oneshot" || this.mode === "parkour" ? null : nextStreak(this.streak);
    this.hud.streak(next ? `${next.name} ${this.streak}/${next.kills}` : "");
    this.nameplates();
    this.trackScore();
    if (this.phase === "playing" && this.lastPhase !== "playing") announcer.say("start");
    this.lastPhase = this.phase;
    this.hud.scoreline(this.mode, me?.team ?? 0, this.teamScore, this.timeLeft, me, leader, isRoundMode(this.mode) ? this.aliveByTeam(me?.team ?? 0) : undefined, this.mode === "oneshot" ? this.latest.filter((p) => p.level > 0).length : undefined);
    const moving = speed > 1;
    const hip = w.hipSpread * this.mods.hipSpreadMult;
    const cone = (hip + (w.adsSpread - hip) * this.weapon.ads) * (moving && this.weapon.ads < 0.5 ? 1.4 : 1);
    const px = (Math.tan(cone) / Math.tan((this.camera.fov * Math.PI) / 360)) * (innerHeight / 2);
    this.hud.crosshair(px, this.weapon.ads > 0.6 || !this.alive || this.move.sprinting);
    this.hud.scoped(scoped);
    this.hud.scoreboard(this.showBoard || (this.phase === "ended" && !this.killcam?.final), this.mode, this.latest, this.names, this.myId);
    if (!this.alive && this.phase === "playing" && this.respawnIn > 0) {
      if (this.respawnIn > 999) this.hud.message(this.spectating ? `Spectating ${esc(this.playerName(this.spectating))} &middot; click or Space for next` : this.mode === "oneshot" ? "Out of lives" : "Eliminated &middot; waiting for the next round", 0.2);
      else this.hud.message(`Respawning in ${Math.ceil(this.respawnIn)}`, 0.2);
    }
    this.hud.debugInfo(this.showDebug
      ? `fps ${this.fps.toFixed(0)}  ping ${this.conn.rtt.toFixed(0)} ms  fake lag ${this.conn.fakeLagMs} ms\n` +
        `draws ${this.renderer.info.render.calls}  tris ${(this.renderer.info.render.triangles / 1000).toFixed(0)}k  dpr ${this.dynRes.dpr.toFixed(2)}  geo ${this.renderer.info.memory.geometries} tex ${this.renderer.info.memory.textures}\n` +
        `server tick ${this.serverTickNow().toFixed(0)}  render tick ${this.renderTick().toFixed(1)}\n` +
        `unacked inputs ${this.pending.length}  last correction ${(this.lastCorrection * 100).toFixed(1)} cm\n` +
        `speed ${speed.toFixed(2)} m/s  ${this.move.grounded ? "ground" : "air"}${this.move.slide > 0 ? " slide" : ""}${this.move.tac > 0 ? " tac" : this.move.sprinting ? " sprint" : ""}${this.move.mantle >= 0 ? " mantle" : ""}`
      : null);
    this.hud.update(dt);
  }

  /** Killcam: replay the last moments from the killer's eyes while waiting to respawn. */
  private killcam: { killer: string; t: number; end: number; final?: () => void; slowFrom?: number } | null = null;
  /** The last player kill of the match, for the final killcam. */
  private lastKill: { killer: string; victim: string; tick: number } | null = null;
  private avatarsHas(id: string) { return id === this.myId || this.avatars.has(id) || (this.latest ?? []).some((p) => p.id === id); }

  /** True while the end-of-match replay is on screen. */
  get finalKillcamOn() { return !!this.killcam?.final; }

  /**
   * Replay the match's last kill for everyone from the killer's eyes, slowing down for the
   * killing shot. Resolves when it ends (at once when there's nothing worth showing).
   */
  async finalKillcam(): Promise<void> {
    // The end message can beat the last snapshot (and its kill event) here: give it a moment.
    await new Promise((r) => setTimeout(r, 250));
    return this.playFinalKillcam();
  }

  private playFinalKillcam(): Promise<void> {
    const k = this.lastKill, last = this.snaps[this.snaps.length - 1];
    if (!k || !last || this.mode === "parkour" || this.mode === "range" || this.settings.killcam === false || k.tick < last.tick - 4 * TICK_RATE || !last.players.has(k.killer)) return Promise.resolve();
    this.stopKillcam();
    const first = this.snaps[0]!.tick;
    return new Promise((resolve) => {
      this.killcam = { killer: k.killer, t: Math.max(first, k.tick - 2.6 * TICK_RATE), end: Math.min(last.tick, k.tick + TICK_RATE * 0.8), final: resolve, slowFrom: k.tick - TICK_RATE * 0.5 };
      const who = k.killer === this.myId ? "You" : esc(this.playerName(k.killer));
      this.hud.killcam(`<b>FINAL KILLCAM</b> &middot; ${who} &rsaquo; ${esc(k.victim === this.myId ? "you" : this.playerName(k.victim))}`, true);
      // Never hold the results screen hostage.
      setTimeout(() => { if (this.killcam?.final === resolve) this.stopKillcam(); }, 7000);
    });
  }
  /** Elimination: the teammate whose view we follow while out of the round. */
  private spectating: string | null = null;
  /** Toggle-to-aim and toggle-to-crouch state. */
  private adsToggled = false;
  private crouchToggled = false;
  private lastAliveSaid = false;

  /** Elimination: tell the last player standing on a team, once a round. */
  private checkLastAlive() {
    if (!isRoundMode(this.mode) || !this.alive || this.lastAliveSaid || this.phase !== "playing") return;
    const me = this.latest?.find((p) => p.id === this.myId);
    if (!me) return;
    const team = (this.latest ?? []).filter((p) => p.team === me.team);
    const enemies = (this.latest ?? []).filter((p) => p.team !== me.team && p.alive);
    if (team.length > 1 && enemies.length && team.every((p) => p.id === this.myId || !p.alive)) {
      this.lastAliveSaid = true;
      this.hud.medal("Last one standing", `${enemies.length} left`);
      announcer.say("lastAlive");
    }
  }

  /** Who is standing on each team, for the Elimination pips (own team first). */
  private aliveByTeam(myTeam: number) {
    const us: boolean[] = [], them: boolean[] = [];
    for (const p of this.latest ?? []) (p.team === myTeam ? us : them).push(p.alive);
    us.sort((a, b) => Number(b) - Number(a));
    them.sort((a, b) => Number(b) - Number(a));
    return { us, them };
  }

  /** Living teammates we can watch while eliminated. */
  private spectateTargets(): string[] {
    const me = this.latest?.find((p) => p.id === this.myId);
    if (!me) return [];
    const solo = !MODES[this.mode].teams;
    return (this.latest ?? []).filter((p) => p.id !== this.myId && p.alive && (solo || p.team === me.team)).map((p) => p.id).sort();
  }

  /** Move to the next living teammate. */
  spectateNext() {
    const ids = this.spectateTargets();
    if (!ids.length) { this.spectating = null; return; }
    const i = this.spectating ? ids.indexOf(this.spectating) : -1;
    this.spectating = ids[(i + 1) % ids.length]!;
  }

  /** Follow a teammate's eyes while out of an Elimination round. */
  private updateSpectate() {
    const out = (isRoundMode(this.mode) || this.mode === "oneshot") && !this.alive && this.phase === "playing" && this.respawnIn > 999;
    if (!out) { this.spectating = null; return; }
    if (!this.spectating || !this.spectateTargets().includes(this.spectating)) { this.spectating = null; this.spectateNext(); }
    if (!this.spectating) return;
    const sp = this.sampleAt(this.spectating, this.renderTick());
    const av = this.avatars.get(this.spectating);
    if (av) av.root.visible = false;
    if (sp) {
      this.camera.position.set(sp.pos.x, sp.pos.y + (sp.crouch || sp.slide ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight), sp.pos.z);
      this.camera.rotation.set(sp.pitch, sp.yaw, 0);
    }
  }


  private startKillcam(killer: string) {
    const last = this.snaps[this.snaps.length - 1];
    if (!last || !last.players.has(killer)) return;
    const first = this.snaps[0]!.tick;
    this.killcam = { killer, t: Math.max(first, last.tick - KILLCAM_SECONDS * TICK_RATE), end: last.tick + 4 };
    this.hud.killcam(`<b>KILLCAM</b> &middot; ${esc(this.playerName(killer))}`, true);
  }

  private stopKillcam() {
    if (!this.killcam) return;
    const killer = this.avatars.get(this.killcam.killer);
    if (killer) killer.root.visible = true;
    const done = this.killcam.final;
    this.killcam = null;
    this.hud.killcam("", false);
    done?.();
  }

  /** A player's interpolated state at a (fractional) server tick. */
  private sampleAt(id: string, tick: number): NetPlayer | null {
    let a: Snap | undefined, b: Snap | undefined;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      const s = this.snaps[i]!;
      if (s.tick <= tick) { a = s; b = this.snaps[i + 1]; break; }
    }
    a ??= this.snaps[0];
    const pa = a?.players.get(id);
    if (!a || !pa) return null;
    const pb = b?.players.get(id) ?? pa;
    const t = b ? Math.max(0, Math.min(1, (tick - a.tick) / (b.tick - a.tick))) : 0;
    return {
      ...pb,
      pos: { x: pa.pos.x + (pb.pos.x - pa.pos.x) * t, y: pa.pos.y + (pb.pos.y - pa.pos.y) * t, z: pa.pos.z + (pb.pos.z - pa.pos.z) * t },
      yaw: angleLerp(pa.yaw, pb.yaw, t), pitch: pa.pitch + (pb.pitch - pa.pitch) * t,
    };
  }

  private renderRemotes(dt: number, rt = this.renderTick(), includeSelf = false) {
    let a: Snap | undefined, b: Snap | undefined;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      const s = this.snaps[i]!;
      if (s.tick <= rt) { a = s; b = this.snaps[i + 1]; break; }
    }
    a ??= this.snaps[0];
    if (!a) return;
    const t = b ? Math.max(0, Math.min(1, (rt - a.tick) / (b.tick - a.tick))) : 0;
    const seen = new Set<string>();
    for (const pa of a.players.values()) {
      if (pa.id === this.myId && !includeSelf) continue;
      const pb = b?.players.get(pa.id) ?? pa;
      seen.add(pa.id);
      const color = this.colorFor(pa);
      const kind = color === TEAM_COLORS[0] ? "soldier" : "enemy";
      let av = this.avatars.get(pa.id);
      if (av && (av.kind !== kind || av.stale)) { this.scene.remove(av.root); av.dispose(); av = undefined; }
      if (!av) { av = new Avatar(kind, color); this.avatars.set(pa.id, av); this.scene.add(av.root); }
      av.update(dt, {
        x: pa.pos.x + (pb.pos.x - pa.pos.x) * t,
        y: pa.pos.y + (pb.pos.y - pa.pos.y) * t,
        z: pa.pos.z + (pb.pos.z - pa.pos.z) * t,
        yaw: angleLerp(pa.yaw, pb.yaw, t), pitch: pa.pitch + (pb.pitch - pa.pitch) * t,
        crouch: pb.crouch, slide: pb.slide, alive: pa.alive && pb.alive, weapon: pb.weapon, zip: pb.zip,
      });
      if (!includeSelf) this.footsteps(pa.id, av.root.position, pb, dt);
    }
    for (const [id, av] of this.avatars) if (!seen.has(id)) { this.scene.remove(av.root); av.dispose(); this.avatars.delete(id); }
  }

  private steps = new Map<string, { x: number; y: number; z: number; acc: number }>();
  /**
   * Footsteps for other players, from how far their avatar moved: enemies carry further than
   * teammates, sprinting is louder, and crouch-walking, sliding, zipping and Ghostline are silent.
   */
  private footsteps(id: string, at: THREE.Vector3, p: NetPlayer, dt: number) {
    let s = this.steps.get(id);
    if (!s) { s = { x: at.x, y: at.y, z: at.z, acc: 0 }; this.steps.set(id, s); }
    const d = Math.hypot(at.x - s.x, at.z - s.z), dy = Math.abs(at.y - s.y);
    s.x = at.x; s.y = at.y; s.z = at.z;
    if (!p.alive || p.zip || p.quiet || p.slide || p.crouch || d > 3 || dt <= 0 || dy / dt > 1.2 || this.phase !== "playing") { s.acc = 0; return; }
    s.acc += d;
    const speed = d / dt, stride = speed > 7 ? 2.3 : 1.8;
    if (s.acc < stride || speed < 1.5) return;
    s.acc = 0;
    const enemy = !MODES[this.mode].teams || p.team !== this.teamOf(this.myId);
    const range = enemy ? 26 : 12;
    const dist = Math.hypot(at.x - this.move.pos.x, at.z - this.move.pos.z);
    if (dist > range) return;
    const vol = Math.pow(1 - dist / range, 1.6) * (speed > 7 ? 1 : 0.6) * (enemy ? 1 : 0.6);
    this.sfx.step(vol, this.pan({ x: at.x, y: at.y, z: at.z }));
  }

  /** My own footsteps, quiet and centred. */
  private stepAcc = 0;
  private ownFootsteps(dt: number) {
    const m = this.move, speed = Math.hypot(m.vel.x, m.vel.z);
    if (!this.alive || !m.grounded || m.crouched || m.slide > 0 || m.zip >= 0 || speed < 1.5) { this.stepAcc = 0; return; }
    this.stepAcc += speed * dt;
    if (this.stepAcc >= (speed > 7 ? 2.3 : 1.8)) { this.stepAcc = 0; this.sfx.step(this.mods.ghost ? 0 : 0.22); }
  }

  dispose() {
    this.running = false;
    this.tips.dispose();
    this.sprays.dispose();
    this.decals.dispose();
    this.ropes.dispose();
    this.course?.dispose();
    for (const n of this.dmgNums) n.el.remove();
    this.dmgNums = [];
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
    if (this.locked) document.exitPointerLock();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.radar.canvas.remove();
    document.body.classList.remove("hardcore");
    this.hud.maxHp = PLAYER.maxHealth;
    this.hud.tag = "";
    this.touch?.dispose();
    this.stopAmbience();
    for (const el of this.plateEls.values()) el.remove();
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
void playerHeight;
