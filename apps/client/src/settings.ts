import type { KeyMap } from "./keybinds.ts";
import type { AttachmentId } from "@sps/shared";
import { DEFAULT_CLASSES, type ClassSlot } from "./armory.ts";
export interface Settings {
  name: string;
  sensitivity: number;
  fov: number;
  volume: number;
  music: number;
  primary: string;
  secondary: string;
  lethal: string;
  tactical: string;
  perks: string[];
  announcer: boolean;
  /** Chosen finish per weapon id. */
  camos: Record<string, string>;
  killcam: boolean;
  quality: "auto" | "low" | "medium" | "high";
  classes: ClassSlot[];
  activeClass: number;
  colorblind: boolean;
  /** Rebound keys; missing actions use the defaults. */
  keys: KeyMap;
  /** Phones: look speed and on-screen button size. */
  touchSens: number;
  touchScale: number;
  /** Controller look speed. */
  padSens?: number;
  /** Controller and touch: slow the aim over enemies. */
  aimAssist?: boolean;
  /** Mouse look speed while aiming, relative to hip. */
  adsSens?: number;
  /** Press once to aim or crouch instead of holding. */
  toggleAds?: boolean;
  toggleCrouch?: boolean;
  /** Scene light multiplier, for dark screens and night maps. */
  brightness?: number;
  /** Chosen attachment per weapon id. */
  attachments: Record<string, AttachmentId>;
  damageNumbers: boolean;
  subtitles?: boolean;
  rumble?: boolean;
  crosshair: { color: string; size: number; thick: number; dot: boolean; dynamic: boolean };
}

const KEY = "sps.settings";
const defaults: Settings = { name: "", sensitivity: 1, fov: 90, volume: 0.6, music: 0.45, primary: "vanta", secondary: "hammer", lethal: "shard", tactical: "fog", perks: ["quickdraw", "secondwind", "resupply"], announcer: true, camos: {}, killcam: true, quality: "auto", classes: DEFAULT_CLASSES.map((c) => ({ ...c, perks: [...c.perks] })), activeClass: 0, colorblind: false, keys: {}, touchSens: 1, touchScale: 1, attachments: {}, damageNumbers: true, crosshair: { color: "#ffffff", size: 8, thick: 2, dot: false, dynamic: true } };

export function loadSettings(): Settings {
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>) };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
