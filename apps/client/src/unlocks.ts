import type { WeaponId } from "@sps/shared";

/** Player level that unlocks each gun. Unlisted guns are open from the start. */
export const WEAPON_UNLOCK: Partial<Record<WeaponId, number>> = {
  wisp: 2, kestrel: 3, burnout: 4, mauler: 5, ferro: 6, ratchet: 7, quill: 8, warden: 9, tallis: 10, sable: 11, bulwark: 12, longbow: 14, grinder: 16,
};

export const unlockLevel = (id: WeaponId) => WEAPON_UNLOCK[id] ?? 1;
export const isUnlocked = (id: WeaponId, level: number) => unlockLevel(id) <= level;

/** Guns unlocked by going from one level to another. */
export const newlyUnlocked = (from: number, to: number) =>
  (Object.entries(WEAPON_UNLOCK) as [WeaponId, number][]).filter(([, lv]) => lv > from && lv <= to).map(([id]) => id);

/** The next gun to unlock after this level, for a "next unlock" hint. */
export function nextUnlock(level: number): { id: WeaponId; level: number } | null {
  const next = (Object.entries(WEAPON_UNLOCK) as [WeaponId, number][]).filter(([, lv]) => lv > level).sort((a, b) => a[1] - b[1])[0];
  return next ? { id: next[0], level: next[1] } : null;
}
