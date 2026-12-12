/** Scorestreaks: rewards for kills in a row without dying. Original names. */
export type StreakId = "pulse" | "mortar";

export const STREAKS = {
  /** Reveals every enemy on your team's radar. */
  pulse: { id: "pulse", kills: 4, name: "Pulse Scan", seconds: 12 },
  /** Shells rain on enemy positions after a short warning. */
  mortar: { id: "mortar", kills: 7, name: "Mortar Barrage", shells: 8, warn: 1.3, gap: 0.45, spread: 3, radius: 5, damage: 170 },
} as const;

export const STREAK_ORDER: StreakId[] = ["pulse", "mortar"];

/** The next streak a player with `kills` in a row is working toward, or null past the last one. */
export function nextStreak(kills: number): (typeof STREAKS)[StreakId] | null {
  for (const id of STREAK_ORDER) if (kills < STREAKS[id].kills) return STREAKS[id];
  return null;
}
