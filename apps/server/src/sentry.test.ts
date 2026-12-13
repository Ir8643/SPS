import { describe, expect, it } from "vitest";
import { MAPS, STREAKS, TICK_SECONDS } from "@sps/shared";
import { aimSentry, type Sentry } from "./sentry.ts";

const sentry = (): Sentry => ({ id: 1, pos: { x: 0, y: 0, z: 0 }, yaw: 0, team: 0, ownerId: "me", until: 99, nextShot: 0 });
const open = { boxes: [], smokes: [] };

describe("sentry", () => {
  it("turns toward the nearest visible enemy and fires once it is facing it", () => {
    const s = sentry();
    const enemy = { id: "e", team: 1, pos: { x: 10, y: 0, z: 0 }, alive: true };
    const far = { id: "f", team: 1, pos: { x: 0, y: 0, z: 20 }, alive: true };
    let r = aimSentry(s, [enemy, far], true, open.boxes, open.smokes);
    expect(r?.target.id).toBe("e");
    expect(r?.fire).toBe(false);
    for (let i = 0; i < 60 && !r?.fire; i++) r = aimSentry(s, [enemy, far], true, open.boxes, open.smokes);
    expect(r?.fire).toBe(true);
    // Facing +x is yaw -PI/2 in this game's convention.
    expect(s.yaw).toBeCloseTo(-Math.PI / 2, 1);
    expect(STREAKS.sentry.turn * TICK_SECONDS).toBeLessThan(0.1);
  });

  it("ignores its owner, teammates, the dead, and anyone out of range or behind a wall", () => {
    const s = sentry();
    const list = [
      { id: "me", team: 0, pos: { x: 2, y: 0, z: 0 }, alive: true },
      { id: "mate", team: 0, pos: { x: 3, y: 0, z: 0 }, alive: true },
      { id: "dead", team: 1, pos: { x: 4, y: 0, z: 0 }, alive: false },
      { id: "far", team: 1, pos: { x: STREAKS.sentry.range + 5, y: 0, z: 0 }, alive: true },
    ];
    expect(aimSentry(s, list, true, open.boxes, open.smokes)).toBeNull();
    const wall = [{ min: { x: 4, y: 0, z: -2 }, max: { x: 5, y: 3, z: 2 } }];
    expect(aimSentry(s, [{ id: "e", team: 1, pos: { x: 8, y: 0, z: 0 }, alive: true }], true, wall, [])).toBeNull();
  });

  it("in free-for-all, anyone but the owner is a target", () => {
    const s = sentry();
    expect(aimSentry(s, [{ id: "x", team: 0, pos: { x: 5, y: 0, z: 0 }, alive: true }], false, open.boxes, open.smokes)?.target.id).toBe("x");
    void MAPS;
  });
});
