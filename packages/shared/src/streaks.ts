import type { PerkMods } from "./perks.ts";

/** Scorestreaks: rewards for kills in a row without dying. Original names. */
export type StreakId = "pulse" | "sentry" | "mortar" | "overdrive";

export const STREAKS = {
  /** Reveals every enemy on your team's radar. */
  pulse: { id: "pulse", kills: 4, name: "Pulse Scan", seconds: 12 },
  /** An automated turret at your feet that tracks and fires at enemies in sight. Explosives destroy it. */
  sentry: { id: "sentry", kills: 6, name: "Sentry", seconds: 25, range: 32, rpm: 360, damage: 13, turn: 3.2, height: 1.05 },
  /** Shells rain on enemy positions after a short warning. */
  mortar: { id: "mortar", kills: 8, name: "Mortar Barrage", shells: 8, warn: 1.3, gap: 0.45, spread: 3, radius: 5, damage: 170 },
  /** You run faster, reload twice as fast and heal quickly for a while. */
  overdrive: { id: "overdrive", kills: 10, name: "Overdrive", seconds: 20, speed: 1.12, reload: 0.5 },
} as const;

export const STREAK_ORDER: StreakId[] = ["pulse", "sentry", "mortar", "overdrive"];

/** Perk modifiers while Overdrive is running. Client and server both use this so prediction matches. */
export function overdriveMods(m: PerkMods): PerkMods {
  const o = STREAKS.overdrive;
  return { ...m, speedMult: m.speedMult * o.speed, reloadMult: m.reloadMult * o.reload, regenDelay: Math.min(m.regenDelay, 1.5), regenRate: Math.max(m.regenRate, 120) };
}

/** The next streak a player with `kills` in a row is working toward, or null past the last one. */
export function nextStreak(kills: number): (typeof STREAKS)[StreakId] | null {
  for (const id of STREAK_ORDER) if (kills < STREAKS[id].kills) return STREAKS[id];
  return null;
}
