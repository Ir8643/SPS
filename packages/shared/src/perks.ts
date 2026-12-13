/** Three perk slots, one pick from each tier. Original names. */
export type PerkId =
  | "quickdraw" | "fleetfoot" | "steadyhand"
  | "secondwind" | "bandolier" | "flakweave"
  | "ghostline" | "resupply" | "anchor";

export interface Perk { id: PerkId; tier: 0 | 1 | 2; name: string; blurb: string }

export const PERKS: Record<PerkId, Perk> = {
  quickdraw: { id: "quickdraw", tier: 0, name: "Quickdraw", blurb: "Aim 30% faster and swap weapons twice as fast." },
  fleetfoot: { id: "fleetfoot", tier: 0, name: "Fleetfoot", blurb: "Move 7% faster in every stance." },
  steadyhand: { id: "steadyhand", tier: 0, name: "Steady Hand", blurb: "35% tighter hip-fire spread." },
  secondwind: { id: "secondwind", tier: 1, name: "Second Wind", blurb: "Health starts coming back after 2.5 s instead of 4, and faster." },
  bandolier: { id: "bandolier", tier: 1, name: "Bandolier", blurb: "One extra lethal and tactical, and 50% more spare ammo." },
  flakweave: { id: "flakweave", tier: 1, name: "Flak Weave", blurb: "Half damage from explosions and hazards; stuns wear off faster." },
  ghostline: { id: "ghostline", tier: 2, name: "Ghostline", blurb: "Never shows on enemy radar, enemy traps ignore you, and your footsteps are silent." },
  resupply: { id: "resupply", tier: 2, name: "Resupply", blurb: "Kills refill your magazine and give back a lethal." },
  anchor: { id: "anchor", tier: 2, name: "Anchor", blurb: "25% less recoil and 25% faster reloads." },
};

export const PERK_TIERS: PerkId[][] = [
  ["quickdraw", "fleetfoot", "steadyhand"],
  ["secondwind", "bandolier", "flakweave"],
  ["ghostline", "resupply", "anchor"],
];
export const DEFAULT_PERKS: PerkId[] = ["quickdraw", "secondwind", "resupply"];

export interface PerkMods {
  adsMult: number;
  swapMult: number;
  reloadMult: number;
  hipSpreadMult: number;
  recoilMult: number;
  speedMult: number;
  regenDelay: number;
  regenRate: number;
  extraGear: number;
  reserveMult: number;
  explosiveMult: number;
  stunMult: number;
  ghost: boolean;
  resupply: boolean;
}

export const NO_PERKS: PerkMods = {
  adsMult: 1, swapMult: 1, reloadMult: 1, hipSpreadMult: 1, recoilMult: 1, speedMult: 1, regenDelay: 4, regenRate: 60,
  extraGear: 0, reserveMult: 1, explosiveMult: 1, stunMult: 1, ghost: false, resupply: false,
};

/** Only one perk per tier counts; unknown ids are ignored. */
export function validPerks(list: readonly string[]): PerkId[] {
  const out: PerkId[] = [];
  PERK_TIERS.forEach((tier, i) => {
    const pick = list.find((p) => (tier as string[]).includes(p)) as PerkId | undefined;
    out.push(pick ?? DEFAULT_PERKS[i]!);
  });
  return out;
}

export function perkMods(perks: readonly PerkId[]): PerkMods {
  const m = { ...NO_PERKS };
  for (const p of perks) {
    switch (p) {
      case "quickdraw": m.adsMult = 0.7; m.swapMult = 0.5; break;
      case "fleetfoot": m.speedMult = 1.07; break;
      case "steadyhand": m.hipSpreadMult = 0.65; break;
      case "secondwind": m.regenDelay = 2.5; m.regenRate = 90; break;
      case "bandolier": m.extraGear = 1; m.reserveMult = 1.5; break;
      case "flakweave": m.explosiveMult = 0.5; m.stunMult = 0.4; break;
      case "ghostline": m.ghost = true; break;
      case "resupply": m.resupply = true; break;
      case "anchor": m.recoilMult = 0.75; m.reloadMult = 0.75; break;
    }
  }
  return m;
}
