import { hash01 } from "./math.ts";
import { PLAYER } from "./tuning.ts";

export type WeaponClass = "ar" | "smg" | "lmg" | "dmr" | "sniper" | "shotgun" | "pistol" | "launcher" | "melee";
export type FireMode = "auto" | "semi" | "burst" | "bolt" | "pump" | "melee";

export interface Weapon {
  id: WeaponId;
  name: string;
  cls: WeaponClass;
  slot: "primary" | "secondary";
  /** Damage per bullet (per pellet for shotguns) at close and far range. */
  damage: [number, number];
  /** Distance where falloff starts and where it reaches the far value (m). */
  range: [number, number];
  rpm: number;
  mode: FireMode;
  burst?: number;
  pellets?: number;
  /** Cone half-angle in radians when hip firing and when aiming. */
  hipSpread: number;
  adsSpread: number;
  adsMs: number;
  reloadMs: number;
  mag: number;
  reserve: number;
  moveMult: number;
  headMult: number;
  /** Vertical kick per shot (radians) and horizontal wobble amplitude. */
  kick: number;
  kickH: number;
  /** Splash radius for explosives (m). */
  splash?: number;
  /** Zoom (field of view divisor) when aiming. */
  zoom: number;
  /** Real-world type, for the loadout screen. */
  type: string;
  role: string;
}

const deg = (d: number) => (d * Math.PI) / 180;

/** The launch roster: original names and stats, real-world archetypes. */
export const WEAPONS = {
  vanta: { id: "vanta", name: "Vanta AR-5", cls: "ar", slot: "primary", type: "5.56 mm carbine", role: "Easy all-rounder",
    damage: [28, 22], range: [22, 40], rpm: 800, mode: "auto", hipSpread: deg(3), adsSpread: deg(0.25), adsMs: 230, reloadMs: 2100,
    mag: 30, reserve: 120, moveMult: 1.0, headMult: 1.5, kick: deg(0.55), kickH: deg(0.25), zoom: 1.35 },
  kestrel: { id: "kestrel", name: "Kestrel 47", cls: "ar", slot: "primary", type: "7.62 mm rifle", role: "Hard-hitting, kicks more",
    damage: [34, 26], range: [20, 38], rpm: 620, mode: "auto", hipSpread: deg(3.4), adsSpread: deg(0.35), adsMs: 260, reloadMs: 2400,
    mag: 30, reserve: 120, moveMult: 0.98, headMult: 1.5, kick: deg(0.85), kickH: deg(0.4), zoom: 1.35 },
  ferro: { id: "ferro", name: "Ferro B9", cls: "ar", slot: "primary", type: "3-round-burst bullpup", role: "Precise mid-range",
    damage: [30, 24], range: [25, 45], rpm: 900, mode: "burst", burst: 3, hipSpread: deg(2.8), adsSpread: deg(0.15), adsMs: 220, reloadMs: 2200,
    mag: 30, reserve: 120, moveMult: 1.0, headMult: 1.5, kick: deg(0.45), kickH: deg(0.15), zoom: 1.4 },
  tallis: { id: "tallis", name: "Tallis BR", cls: "ar", slot: "primary", type: "7.62 mm battle rifle", role: "Long lanes",
    damage: [40, 30], range: [28, 50], rpm: 550, mode: "auto", hipSpread: deg(3.8), adsSpread: deg(0.2), adsMs: 280, reloadMs: 2500,
    mag: 20, reserve: 100, moveMult: 0.95, headMult: 1.5, kick: deg(1.0), kickH: deg(0.35), zoom: 1.5 },
  wisp: { id: "wisp", name: "Wisp 9", cls: "smg", slot: "primary", type: "Compact 9 mm SMG", role: "Fast and steady",
    damage: [25, 16], range: [10, 25], rpm: 900, mode: "auto", hipSpread: deg(2.2), adsSpread: deg(0.6), adsMs: 170, reloadMs: 1900,
    mag: 32, reserve: 128, moveMult: 1.05, headMult: 1.4, kick: deg(0.4), kickH: deg(0.3), zoom: 1.2 },
  hornet: { id: "hornet", name: "Hornet V", cls: "smg", slot: "primary", type: "High-rate .45 SMG", role: "Shreds up close",
    damage: [22, 14], range: [8, 20], rpm: 1100, mode: "auto", hipSpread: deg(2.0), adsSpread: deg(0.7), adsMs: 160, reloadMs: 1800,
    mag: 30, reserve: 120, moveMult: 1.05, headMult: 1.4, kick: deg(0.35), kickH: deg(0.35), zoom: 1.2 },
  ratchet: { id: "ratchet", name: "Ratchet PDW", cls: "smg", slot: "primary", type: "Bullpup PDW", role: "Holds a room",
    damage: [22, 16], range: [12, 26], rpm: 950, mode: "auto", hipSpread: deg(2.4), adsSpread: deg(0.6), adsMs: 190, reloadMs: 2600,
    mag: 50, reserve: 150, moveMult: 1.03, headMult: 1.4, kick: deg(0.3), kickH: deg(0.25), zoom: 1.2 },
  bulwark: { id: "bulwark", name: "Bulwark 60", cls: "lmg", slot: "primary", type: "Belt-fed machine gun", role: "Lane lockdown",
    damage: [30, 26], range: [25, 45], rpm: 650, mode: "auto", hipSpread: deg(4.5), adsSpread: deg(0.45), adsMs: 400, reloadMs: 5200,
    mag: 100, reserve: 200, moveMult: 0.9, headMult: 1.4, kick: deg(0.6), kickH: deg(0.45), zoom: 1.4 },
  grinder: { id: "grinder", name: "Grinder L", cls: "lmg", slot: "primary", type: "Box-mag light machine gun", role: "Mobile support",
    damage: [32, 27], range: [24, 42], rpm: 700, mode: "auto", hipSpread: deg(4.0), adsSpread: deg(0.4), adsMs: 350, reloadMs: 3800,
    mag: 60, reserve: 180, moveMult: 0.92, headMult: 1.4, kick: deg(0.65), kickH: deg(0.4), zoom: 1.4 },
  lantern: { id: "lantern", name: "Lantern DMR", cls: "dmr", slot: "primary", type: "Semi-auto 7.62 mm rifle", role: "Two-shot body",
    damage: [50, 45], range: [35, 70], rpm: 300, mode: "semi", hipSpread: deg(4.5), adsSpread: deg(0.05), adsMs: 280, reloadMs: 2600,
    mag: 15, reserve: 60, moveMult: 0.95, headMult: 1.5, kick: deg(1.6), kickH: deg(0.3), zoom: 2.2 },
  sable: { id: "sable", name: "Sable 14", cls: "dmr", slot: "primary", type: "Enhanced 7.62 mm marksman rifle", role: "Fast follow-ups, low kick",
    damage: [40, 34], range: [30, 60], rpm: 420, mode: "semi", hipSpread: deg(4), adsSpread: deg(0.05), adsMs: 250, reloadMs: 2300,
    mag: 20, reserve: 80, moveMult: 0.97, headMult: 1.6, kick: deg(1.1), kickH: deg(0.2), zoom: 1.8 },
  quill: { id: "quill", name: "Quill", cls: "sniper", slot: "primary", type: "Light bolt-action", role: "Aggressive sniping",
    damage: [95, 95], range: [100, 200], rpm: 55, mode: "bolt", hipSpread: deg(5), adsSpread: deg(0.0), adsMs: 320, reloadMs: 2800,
    mag: 5, reserve: 25, moveMult: 0.93, headMult: 2, kick: deg(3), kickH: deg(0.5), zoom: 3.5 },
  longbow: { id: "longbow", name: "Longbow 50", cls: "sniper", slot: "primary", type: "Heavy .50 bolt-action", role: "Classic one-shot",
    damage: [155, 150], range: [100, 200], rpm: 45, mode: "bolt", hipSpread: deg(6), adsSpread: deg(0.0), adsMs: 420, reloadMs: 3400,
    mag: 5, reserve: 20, moveMult: 0.9, headMult: 2, kick: deg(4), kickH: deg(0.6), zoom: 5 },
  breaker: { id: "breaker", name: "Breaker 12", cls: "shotgun", slot: "primary", type: "Pump-action shotgun", role: "Doorway king",
    damage: [18, 6], range: [6, 14], rpm: 70, mode: "pump", pellets: 8, hipSpread: deg(5), adsSpread: deg(3.6), adsMs: 250, reloadMs: 3200,
    mag: 6, reserve: 30, moveMult: 1.0, headMult: 1.2, kick: deg(3), kickH: deg(0.6), zoom: 1.15 },
  mauler: { id: "mauler", name: "Mauler", cls: "shotgun", slot: "primary", type: "Semi-auto drum shotgun", role: "Forgiving close range",
    damage: [15, 5], range: [5, 12], rpm: 240, mode: "semi", pellets: 6, hipSpread: deg(5.5), adsSpread: deg(4), adsMs: 260, reloadMs: 3600,
    mag: 10, reserve: 30, moveMult: 0.98, headMult: 1.2, kick: deg(2), kickH: deg(0.5), zoom: 1.15 },
  hammer: { id: "hammer", name: "Hammer .45", cls: "pistol", slot: "secondary", type: ".45 semi-auto pistol", role: "Reliable backup",
    damage: [34, 24], range: [10, 25], rpm: 400, mode: "semi", hipSpread: deg(1.8), adsSpread: deg(0.4), adsMs: 140, reloadMs: 1500,
    mag: 8, reserve: 48, moveMult: 1.05, headMult: 1.5, kick: deg(1.2), kickH: deg(0.3), zoom: 1.15 },
  warden: { id: "warden", name: "Warden .357", cls: "pistol", slot: "secondary", type: ".357 revolver", role: "Three body shots, two to the head",
    damage: [55, 38], range: [12, 30], rpm: 150, mode: "semi", hipSpread: deg(2.0), adsSpread: deg(0.3), adsMs: 170, reloadMs: 2400,
    mag: 6, reserve: 36, moveMult: 1.03, headMult: 1.6, kick: deg(2.6), kickH: deg(0.5), zoom: 1.2 },
  spur: { id: "spur", name: "Spur", cls: "pistol", slot: "secondary", type: "Machine pistol", role: "Panic button",
    damage: [20, 12], range: [7, 18], rpm: 1000, mode: "auto", hipSpread: deg(2.5), adsSpread: deg(1.0), adsMs: 130, reloadMs: 1600,
    mag: 20, reserve: 80, moveMult: 1.05, headMult: 1.4, kick: deg(0.5), kickH: deg(0.45), zoom: 1.1 },
  burnout: { id: "burnout", name: "Burnout", cls: "launcher", slot: "secondary", type: "Shoulder-fired rocket", role: "Counters campers",
    damage: [160, 160], range: [100, 200], rpm: 40, mode: "semi", hipSpread: deg(1.5), adsSpread: deg(0.2), adsMs: 450, reloadMs: 3500,
    mag: 1, reserve: 2, moveMult: 0.92, headMult: 1, kick: deg(3), kickH: deg(0.5), splash: 4, zoom: 1.3 },
  knife: { id: "knife", name: "Combat Knife", cls: "melee", slot: "secondary", type: "Knife", role: "Gun Game finisher",
    damage: [150, 150], range: [2.4, 2.4], rpm: 100, mode: "melee", hipSpread: 0, adsSpread: 0, adsMs: 100, reloadMs: 0,
    mag: 0, reserve: 0, moveMult: 1.1, headMult: 1, kick: 0, kickH: 0, zoom: 1 },
} as const satisfies Record<string, Omit<Weapon, "id"> & { id: string }>;

export type WeaponId = keyof typeof WEAPONS;
export const weapon = (id: WeaponId): Weapon => WEAPONS[id] as Weapon;
export const PRIMARY_IDS = (Object.keys(WEAPONS) as WeaponId[]).filter((k) => WEAPONS[k].slot === "primary");
export const SECONDARY_IDS = (Object.keys(WEAPONS) as WeaponId[]).filter((k) => WEAPONS[k].slot === "secondary" && k !== "knife");

/** Gun Game ladder: 15 guns, then a knife kill to win. */
export const GUN_GAME_LADDER: WeaponId[] = [
  "hornet", "wisp", "ratchet", "vanta", "kestrel", "ferro", "tallis", "grinder", "bulwark",
  "mauler", "breaker", "lantern", "quill", "spur", "hammer", "knife",
];

export const MELEE = { range: 2.4, damage: PLAYER.maxHealth, cooldown: 0.7 } as const;

/** Damage at a distance with linear falloff between range[0] and range[1]. */
export function damageAt(w: Weapon, distance: number): number {
  const [near, far] = w.range;
  if (distance <= near) return w.damage[0];
  if (distance >= far) return w.damage[1];
  const t = (distance - near) / (far - near);
  return w.damage[0] + (w.damage[1] - w.damage[0]) * t;
}

/** Deterministic spread offset (yaw, pitch) for a shot/pellet. */
export function spreadOffset(w: Weapon, ads: number, seq: number, pellet: number, moving: boolean, hipMult = 1): [number, number] {
  const cone = (w.hipSpread * hipMult + (w.adsSpread - w.hipSpread * hipMult) * ads) * (moving && ads < 0.5 ? 1.4 : 1);
  const r = cone * Math.sqrt(hash01(seq, pellet * 2 + 1));
  const a = hash01(seq, pellet * 2 + 2) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** Recoil for the n-th shot in a string: mostly up, with a learnable side pattern. */
export function recoilFor(w: Weapon, shotIndex: number): [number, number] {
  const side = Math.sin(shotIndex * 0.9) * w.kickH + (hash01(shotIndex, w.name.length) - 0.5) * w.kickH * 0.5;
  const up = w.kick * (shotIndex < 3 ? 1.2 : 1);
  return [side, up];
}

/** Time-to-kill in ms against a full-health player at close range, body shots. */
export function closeTtk(w: Weapon): number {
  const perShot = w.damage[0] * (w.pellets ?? 1);
  const shots = Math.ceil(PLAYER.maxHealth / perShot);
  return ((shots - 1) * 60000) / w.rpm;
}
