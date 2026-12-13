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
  it("has nine maps", () => expect(MAP_IDS.length).toBe(9));
});

describe("rooftops", () => {
  it("the crate and AC steps lead onto a corner roof", async () => {
    const { TICK_SECONDS, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
    const ctx = { boxes: MAPS.rooftops.boxes, speedMult: 1, ads: false, canMove: true };
    let s = newMoveState({ x: -17.4, y: 0, z: -20 });
    // Walk and hop toward a step until standing on top of it.
    const climb = (yaw: number, top: number) => {
      for (let i = 0; i < 180 && !(s.grounded && s.mantle < 0 && Math.abs(s.pos.y - top) < 0.05); i++) {
        s = stepMovement(s, { ...emptyInput(i), forward: 1, jump: i % 20 === 0, yaw }, TICK_SECONDS, ctx);
      }
      return s.pos.y;
    };
    expect(climb(Math.PI, 1.6)).toBeCloseTo(1.6, 1); // north onto the crate
    expect(climb(Math.PI / 2, 3.2)).toBeCloseTo(3.2, 1); // west onto the AC unit
    expect(climb(Math.PI, 5)).toBeCloseTo(5, 1); // north onto the roof
  });
});

describe("launch pads", () => {
  for (const id of MAP_IDS) {
    for (const [i, p] of (MAPS[id].pads ?? []).entries()) {
      it(`${id} pad ${i} lands near its target`, async () => {
        const { TICK_SECONDS, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
        const map = MAPS[id];
        const ctx = { boxes: map.boxes, pads: map.pads, speedMult: 1, ads: false, canMove: true };
        let s = newMoveState({ ...p.at });
        let launched = false;
        for (let t = 0; t < 400; t++) {
          // Holding sprint-forward along the arc must not carry you past the landing.
          const yaw = Math.atan2(-(p.to.x - p.at.x), -(p.to.z - p.at.z));
          s = stepMovement(s, { ...emptyInput(t), forward: launched ? 1 : 0, sprint: launched, yaw }, TICK_SECONDS, ctx);
          if (!s.grounded) launched = true;
          if (launched && s.grounded) break;
        }
        expect(collidesAny(playerAabb({ ...p.at, y: p.at.y + 0.05 }, PLAYER.radius, PLAYER.height), map.boxes), "pad sits in the open").toBe(false);
        expect(launched).toBe(true);
        expect(s.pos.y).toBeCloseTo(p.to.y, 1);
        expect(Math.hypot(s.pos.x - p.to.x, s.pos.z - p.to.z)).toBeLessThan(1.2);
      });
    }
  }
});

describe("ziplines", () => {
  it("rooftops: jump into the cable, ride it to the far roof and let go", async () => {
    const { TICK_SECONDS, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
    const map = MAPS.rooftops;
    const ctx = { boxes: map.boxes, zips: map.zips, speedMult: 1, ads: false, canMove: true };
    let s = newMoveState({ x: -15, y: 5, z: -10.5 });
    let rode = false;
    for (let t = 0; t < 400; t++) {
      s = stepMovement(s, { ...emptyInput(t), jump: t === 2, yaw: Math.PI }, TICK_SECONDS, ctx);
      if (s.zip >= 0) rode = true;
      if (rode && s.zip < 0 && s.grounded) break;
    }
    expect(rode).toBe(true);
    expect(s.pos.y).toBeCloseTo(5, 1);
    expect(s.pos.z).toBeGreaterThan(10);
  });
});

describe("every zipline", () => {
  for (const id of MAP_IDS) {
    for (const [i, z] of (MAPS[id].zips ?? []).entries()) {
      it(`${id} zip ${i}: ride from a to b and land standing`, async () => {
        const { TICK_SECONDS, ZIP, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
        const map = MAPS[id];
        const ctx = { boxes: map.boxes, zips: map.zips, speedMult: 1, ads: false, canMove: true };
        // Start just under the a end, in the air, looking toward b.
        let s = newMoveState({ x: z.a.x, y: z.a.y - ZIP.hang - 0.2, z: z.a.z });
        s.grounded = false;
        const yaw = Math.atan2(-(z.b.x - z.a.x), -(z.b.z - z.a.z));
        let rode = false;
        for (let t = 0; t < 600; t++) {
          s = stepMovement(s, { ...emptyInput(t), yaw }, TICK_SECONDS, ctx);
          if (s.zip === i) rode = true;
          if (rode && s.zip < 0 && s.grounded) break;
        }
        expect(rode).toBe(true);
        expect(s.grounded).toBe(true);
        expect(Math.hypot(s.pos.x - z.b.x, s.pos.z - z.b.z)).toBeLessThan(5);
      });
    }
  }
});
