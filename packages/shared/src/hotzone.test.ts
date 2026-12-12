import { describe, expect, it } from "vitest";
import { HOTZONE, MAPS, MAP_IDS, hotzonePoints, zoneOwner } from "./index.ts";

describe("hotzone", () => {
  it("finds several open capture points on every map", () => {
    for (const id of MAP_IDS) {
      const pts = hotzonePoints(MAPS[id]);
      expect(pts.length, id).toBeGreaterThanOrEqual(2);
      for (const p of pts) {
        expect(Math.abs(p.x) + HOTZONE.radius, id).toBeLessThan(MAPS[id].half);
        // Fair: every point has its mirror for the other team.
        expect(pts.some((q) => Math.abs(q.x + p.x) < 0.11 && Math.abs(q.z + p.z) < 0.11), id).toBe(true);
      }
    }
  });

  it("is deterministic", () => {
    expect(hotzonePoints(MAPS.downtown)).toEqual(hotzonePoints(MAPS.downtown));
  });

  it("works out the owner", () => {
    expect(zoneOwner([])).toBe(-1);
    expect(zoneOwner([1, 1])).toBe(1);
    expect(zoneOwner([0, 1])).toBe(2);
  });
});
