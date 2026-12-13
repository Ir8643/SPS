import { describe, expect, it } from "vitest";
import { BREACH, MAPS, MAP_IDS, attackersIn, breachSites, siteAt } from "./index.ts";

describe("breach", () => {
  it("puts two fair, separate sites on every map", () => {
    for (const id of MAP_IDS) {
      const map = MAPS[id];
      const [a, b] = breachSites(map);
      expect(a!.label + b!.label).toBe("AB");
      expect(Math.hypot(a!.x - b!.x, a!.z - b!.z), id).toBeGreaterThan(BREACH.siteRadius * 4);
      expect(Math.abs(a!.x) + a!.r, id).toBeLessThan(map.half);
      expect(Math.abs(a!.z) + a!.r, id).toBeLessThan(map.half);
      // Each site is about as far from one spawn as from the other.
      const near = (p: { x: number; z: number }, t: number) => map.spawns[t]!.reduce((n, s) => n + Math.hypot(s.x - p.x, s.z - p.z), 0) / map.spawns[t]!.length;
      for (const s of [a!, b!]) expect(Math.abs(near(s, 0) - near(s, 1)), `${id} ${s.label}`).toBeLessThan(3);
    }
  });

  it("swaps sides every round", () => {
    expect([1, 2, 3, 4].map(attackersIn)).toEqual([0, 1, 0, 1]);
  });

  it("finds the site you stand in", () => {
    const sites = breachSites(MAPS.yard);
    expect(siteAt(sites, sites[1]!.x, sites[1]!.z)?.label).toBe("B");
    expect(siteAt(sites, 0, 0)).toBe(null);
  });
});
