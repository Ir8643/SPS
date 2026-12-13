import { describe, expect, it } from "vitest";
import { MOVE, MUTATOR_IDS, MUTATORS, TICK_SECONDS, emptyInput, gravityFor, newMoveState, stepMovement } from "./index.ts";

const apex = (gravityMult: number) => {
  let s = newMoveState({ x: 0, y: 0, z: 0 });
  let top = 0;
  for (let i = 0; i < 400; i++) {
    s = stepMovement(s, { ...emptyInput(i), jump: i === 1 }, TICK_SECONDS, { boxes: [], speedMult: 1, ads: false, canMove: true, gravityMult });
    top = Math.max(top, s.pos.y);
    if (i > 5 && s.grounded) break;
  }
  return top;
};

describe("mutators", () => {
  it("every mutator has a name", () => { for (const id of MUTATOR_IDS) expect(MUTATORS[id].name.length).toBeGreaterThan(0); });
  it("low gravity jumps about 1/0.45 times as high", () => {
    expect(Math.abs(apex(1) - MOVE.jumpHeight)).toBeLessThan(0.15);
    expect(apex(gravityFor("lowgrav")) / apex(1)).toBeCloseTo(1 / 0.45, 0);
    expect(gravityFor("none")).toBe(1);
  });
});

describe("turbo", () => {
  it("runs 25% faster", async () => {
    const { speedFor } = await import("./index.ts");
    const run = (speedMult: number) => {
      let s = newMoveState({ x: 0, y: 0, z: 0 });
      for (let i = 0; i < 120; i++) s = stepMovement(s, { ...emptyInput(i), forward: 1 }, TICK_SECONDS, { boxes: [], speedMult, ads: false, canMove: true });
      return Math.hypot(s.vel.x, s.vel.z);
    };
    expect(run(speedFor("turbo")) / run(speedFor("none"))).toBeCloseTo(1.25, 1);
  });
});
