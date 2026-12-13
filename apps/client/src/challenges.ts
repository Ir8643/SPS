import { WEAPONS, type WeaponClass } from "@sps/shared";
import type { MatchStats } from "./profile.ts";

/** Three new challenges every day (local time), the same for everyone on that date. */
export interface ChallengeDef {
  id: string;
  text: string;
  goal: number;
  xp: number;
  /** Progress this match adds. */
  gain: (m: MatchStats, won: boolean) => number;
  /** Single-match goals don't add up across matches. */
  oneMatch?: boolean;
}

const classKills = (cls: WeaponClass) => (m: MatchStats) =>
  Object.entries(m.byWeapon).reduce((n, [id, k]) => n + (WEAPONS[id as keyof typeof WEAPONS]?.cls === cls ? k : 0), 0);

export const CHALLENGES: ChallengeDef[] = [
  { id: "kills15", text: "Get 15 kills", goal: 15, xp: 800, gain: (m) => m.kills },
  { id: "kills30", text: "Get 30 kills", goal: 30, xp: 1500, gain: (m) => m.kills },
  { id: "heads6", text: "Land 6 headshot kills", goal: 6, xp: 1000, gain: (m) => m.headshots },
  { id: "ar8", text: "Get 8 kills with assault rifles", goal: 8, xp: 900, gain: classKills("ar") },
  { id: "smg8", text: "Get 8 kills with SMGs", goal: 8, xp: 900, gain: classKills("smg") },
  { id: "sniper4", text: "Get 4 kills with sniper rifles", goal: 4, xp: 1000, gain: classKills("sniper") },
  { id: "shotgun6", text: "Get 6 kills with shotguns", goal: 6, xp: 900, gain: classKills("shotgun") },
  { id: "pistol4", text: "Get 4 kills with pistols", goal: 4, xp: 900, gain: classKills("pistol") },
  { id: "lmg6", text: "Get 6 kills with machine guns", goal: 6, xp: 900, gain: classKills("lmg") },
  { id: "gear3", text: "Get 3 kills with lethal gear", goal: 3, xp: 900, gain: (m) => m.gearKills },
  { id: "knife2", text: "Get 2 knife kills", goal: 2, xp: 1000, gain: (m) => m.knifeKills },
  { id: "trick5", text: "Get 5 slide, air or mantle kills", goal: 5, xp: 1100, gain: (m) => m.trickKills ?? 0 },
  { id: "streak5", text: "Get a 5 kill streak in one match", goal: 5, xp: 1000, gain: (m) => m.bestStreak, oneMatch: true },
  { id: "win2", text: "Win 2 matches", goal: 2, xp: 1000, gain: (_m, won) => (won ? 1 : 0) },
  { id: "play3", text: "Finish 3 matches", goal: 3, xp: 600, gain: () => 1 },
];

interface Daily { day: string; ids: string[]; progress: number[]; done: boolean[] }
const KEY = "sps.daily";

export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Pick 3 distinct challenges from the date alone. */
export function pickFor(day: string): string[] {
  let h = 2166136261;
  for (const ch of day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const pool = CHALLENGES.map((c) => c.id);
  const out: string[] = [];
  while (out.length < 3) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    const id = pool.splice(h % pool.length, 1)[0]!;
    // Keep the two kill-count challenges apart so a day is not just "get kills".
    if (id.startsWith("kills") && out.some((o) => o.startsWith("kills"))) continue;
    out.push(id);
  }
  return out;
}

export function loadDaily(): Daily {
  const day = today();
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Daily | null;
    if (d && d.day === day) return d;
  } catch { /* fall through */ }
  const ids = pickFor(day);
  return { day, ids, progress: ids.map(() => 0), done: ids.map(() => false) };
}

const def = (id: string) => CHALLENGES.find((c) => c.id === id)!;

/** Add one match; returns the challenges completed by it. */
export function recordDaily(m: MatchStats, won: boolean): ChallengeDef[] {
  const d = loadDaily();
  const finished: ChallengeDef[] = [];
  d.ids.forEach((id, i) => {
    if (d.done[i]) return;
    const c = def(id);
    const g = c.gain(m, won);
    d.progress[i] = c.oneMatch ? Math.max(d.progress[i]!, g) : d.progress[i]! + g;
    if (d.progress[i]! >= c.goal) { d.done[i] = true; d.progress[i] = c.goal; finished.push(c); }
  });
  localStorage.setItem(KEY, JSON.stringify(d));
  return finished;
}

export function dailyView(): { def: ChallengeDef; progress: number; done: boolean }[] {
  const d = loadDaily();
  return d.ids.map((id, i) => ({ def: def(id), progress: d.progress[i]!, done: d.done[i]! }));
}

/** Time until local midnight, "5h 12m". */
export function resetsIn(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const mins = Math.ceil((next.getTime() - now.getTime()) / 60000);
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
