import { describe, expect, it } from "vitest";
import { MAPS, MAP_IDS, PLAYER, collidesAny, playerAabb } from "./index.ts";

describe("maps", () => {
  for (const id of MAP_IDS) {
    it(`${id}: every spawn is clear of geometry and inside the play area`, () => {
      const map = MAPS[id];
      for (const team of map.spawns) {
        for (const s of team) {
          expect(Math.abs(s.x)).toBeLessThan(map.half - PLAYER.radius);
          expect(Math.abs(s.z)).toBeLessThan(map.half - PLAYER.radius);
          expect(collidesAny(playerAabb({ x: s.x, y: s.y + 0.05, z: s.z }, PLAYER.radius, PLAYER.height), map.boxes), `${id} spawn ${s.x},${s.z}`).toBe(false);
        }
      }
    });
  }
  it("has seven maps", () => expect(MAP_IDS.length).toBe(7));
});
