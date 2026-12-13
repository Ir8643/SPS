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
  it("has eleven maps", () => expect(MAP_IDS.length).toBe(11));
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

describe("parkour course", () => {
  it("has a start and rings in open air inside the map, and zip rings sit under a cable", async () => {
    const { MAPS, MAP_IDS, ZIP, PLAYER, inRing, collidesAny, playerAabb } = await import("./index.ts");
    const withCourse = MAP_IDS.filter((id) => MAPS[id].course);
    expect(withCourse.length).toBeGreaterThan(0);
    for (const id of withCourse) {
      const map = MAPS[id];
      const [start, ...rings] = map.course!;
      expect(rings.length).toBeGreaterThanOrEqual(5);
      expect(collidesAny(playerAabb(start!, PLAYER.radius, PLAYER.height), map.boxes)).toBe(false);
      for (const r of rings) {
        expect(Math.abs(r.x) < map.half && Math.abs(r.z) < map.half).toBe(true);
        // A player standing or hanging at the ring's height fits there.
        expect(collidesAny(playerAabb({ x: r.x, y: r.y - 1, z: r.z }, PLAYER.radius, PLAYER.height), map.boxes)).toBe(false);
        expect(inRing({ x: r.x, y: r.y - 1, z: r.z }, r)).toBe(true);
        // High rings away from roofs must be on a zipline.
        const onRoof = map.boxes.some((b) => b.max.y >= 4 && Math.abs(b.max.y - (r.y - 1.2)) < 0.3 && r.x >= b.min.x && r.x <= b.max.x && r.z >= b.min.z && r.z <= b.max.z);
        if (r.y > 6 && !onRoof) {
          const near = (map.zips ?? []).some((z) => {
            const dx = z.b.x - z.a.x, dz = z.b.z - z.a.z;
            const t = ((r.x - z.a.x) * dx + (r.z - z.a.z) * dz) / (dx * dx + dz * dz);
            const px = z.a.x + dx * t, pz = z.a.z + dz * t, py = z.a.y + (z.b.y - z.a.y) * t - ZIP.hang;
            return t > 0 && t < 1 && Math.hypot(px - r.x, pz - r.z) < 0.5 && Math.abs(py + 1 - r.y) < 1;
          });
          expect(near).toBe(true);
        }
      }
    }
  });
});

describe("depot", () => {
  it("the crate and stair tower lead up onto the footbridge", async () => {
    const { TICK_SECONDS, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
    const ctx = { boxes: MAPS.depot.boxes, speedMult: 1, ads: false, canMove: true };
    let s = newMoveState({ x: -2.3, y: 0, z: -14 });
    const climb = (yaw: number, top: number) => {
      for (let i = 0; i < 240 && !(s.grounded && s.mantle < 0 && Math.abs(s.pos.y - top) < 0.05); i++) {
        s = stepMovement(s, { ...emptyInput(i), forward: 1, jump: i % 20 === 0, yaw }, TICK_SECONDS, ctx);
      }
      return s.pos.y;
    };
    expect(climb(Math.PI, 1.6)).toBeCloseTo(1.6, 1); // north onto the crate
    expect(climb(-Math.PI / 2, 3.2)).toBeCloseTo(3.2, 1); // east onto the stair tower
    expect(climb(Math.PI, 4.8)).toBeCloseTo(4.8, 1); // north onto the bridge
  });
});

describe("reactor", () => {
  it("the crate and steel step lead up onto the catwalk", async () => {
    const { TICK_SECONDS, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
    const ctx = { boxes: MAPS.reactor.boxes, speedMult: 1, ads: false, canMove: true };
    let s = newMoveState({ x: 5.5, y: 0, z: -15 });
    const climb = (top: number) => {
      for (let i = 0; i < 240 && !(s.grounded && s.mantle < 0 && Math.abs(s.pos.y - top) < 0.05); i++) {
        s = stepMovement(s, { ...emptyInput(i), forward: 1, jump: i % 20 === 0, yaw: Math.PI }, TICK_SECONDS, ctx);
      }
      return s.pos.y;
    };
    expect(climb(1.5)).toBeCloseTo(1.5, 1);
    expect(climb(2.9)).toBeCloseTo(2.9, 1);
    expect(climb(4.3)).toBeCloseTo(4.3, 1);
  });

  it("the pad lands on the core roof", async () => {
    const { TICK_SECONDS, emptyInput, newMoveState, stepMovement } = await import("./index.ts");
    const map = MAPS.reactor;
    const ctx = { boxes: map.boxes, pads: map.pads, speedMult: 1, ads: false, canMove: true };
    let s = newMoveState({ x: 0, y: 0, z: -8 });
    for (let i = 0; i < 300; i++) s = stepMovement(s, { ...emptyInput(i), forward: i < 20 ? 1 : 0, yaw: Math.PI }, TICK_SECONDS, ctx);
    expect(s.pos.y).toBeCloseTo(3.5, 1);
  });
});

describe("course hints", () => {
  it("each course with hints has one per ring", () => {
    for (const id of MAP_IDS) {
      const m = MAPS[id];
      if (m.courseHints) expect(m.courseHints.length).toBe(m.course!.length - 1);
    }
  });
});
