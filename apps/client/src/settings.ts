export interface Settings {
  name: string;
  sensitivity: number;
  fov: number;
  volume: number;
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
}

const KEY = "sps.settings";
const defaults: Settings = { name: "", sensitivity: 1, fov: 90, volume: 0.6, primary: "vanta", secondary: "hammer", lethal: "shard", tactical: "fog", perks: ["quickdraw", "secondwind", "resupply"], announcer: true, camos: {}, killcam: true, quality: "auto" };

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
