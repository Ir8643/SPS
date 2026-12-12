import { describe, expect, it } from "vitest";
import { TICK_SECONDS, emptyInput, newWeaponState, perkMods, stepWeapon, validPerks } from "./index.ts";

describe("perks", () => {
  it("keeps one valid perk per tier and fills gaps with defaults", () => {
    expect(validPerks(["fleetfoot", "anchor", "nonsense", "quickdraw"])).toEqual(["fleetfoot", "secondwind", "anchor"]);
  });
  it("Quickdraw aims faster", () => {
    const ticksToAds = (perks: Parameters<typeof perkMods>[0]) => {
      const ws = newWeaponState(["vanta", "hammer"]);
      const mods = perkMods(perks);
      let n = 0;
      while (ws.ads < 1 && n < 200) { stepWeapon(ws, { ...emptyInput(n), ads: true }, TICK_SECONDS, false, true, mods); n++; }
      return n;
    };
    expect(ticksToAds(["quickdraw"])).toBeLessThan(ticksToAds(["fleetfoot"]) * 0.75);
  });
});
