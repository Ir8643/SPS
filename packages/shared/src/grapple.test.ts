import { describe, expect, it } from "vitest";
import { GRAPPLE, TICK_SECONDS, emptyInput, newMoveState, stepMovement, grappleTarget } from "./index.ts";

// A tall wall 12 m north of the player.
const wall = { min: { x: -5, y: 0, z: 12 }, max: { x: 5, y: 8, z: 13 } };
const ctx = { boxes: [wall], speedMult: 1, ads: false, canMove: true };
const north = Math.PI;

describe("grapple hook", () => {
  it("bites a wall in range and reels the player toward it, up off the ground", () => {
    let s = newMoveState({ x: 0, y: 0, z: 0 });
    expect(grappleTarget(s, north, 0.35, [wall])).not.toBeNull();
    s = stepMovement(s, { ...emptyInput(1), yaw: north, pitch: 0.35, tactical: true }, TICK_SECONDS, { ...ctx, grapple: true });
    expect(s.hook).toBeTruthy();
    for (let i = 0; i < 40; i++) s = stepMovement(s, { ...emptyInput(i + 2), yaw: north, pitch: 0.35 }, TICK_SECONDS, ctx);
    expect(s.pos.z).toBeGreaterThan(4);
    expect(s.pos.y).toBeGreaterThan(1);
    expect(Math.hypot(s.vel.x, s.vel.y, s.vel.z)).toBeLessThanOrEqual(GRAPPLE.maxSpeed + 1e-6);
  });
  it("does nothing without the gear, out of range, or aimed at the floor", () => {
    let s = newMoveState({ x: 0, y: 0, z: 0 });
    s = stepMovement(s, { ...emptyInput(1), yaw: north, pitch: 0.35, tactical: true }, TICK_SECONDS, ctx);
    expect(s.hook ?? null).toBeNull();
    const far = newMoveState({ x: 0, y: 0, z: -GRAPPLE.range });
    expect(grappleTarget(far, north, 0.2, [wall])).toBeNull();
    expect(grappleTarget(newMoveState({ x: 0, y: 0, z: 0 }), north, -0.6, [wall])).toBeNull();
  });
  it("lets go on jump with a hop", () => {
    let s = newMoveState({ x: 0, y: 0, z: 0 });
    s = stepMovement(s, { ...emptyInput(1), yaw: north, pitch: 0.35, tactical: true }, TICK_SECONDS, { ...ctx, grapple: true });
    for (let i = 0; i < 10; i++) s = stepMovement(s, { ...emptyInput(i + 2), yaw: north, pitch: 0.35 }, TICK_SECONDS, ctx);
    s = stepMovement(s, { ...emptyInput(20), yaw: north, jump: true }, TICK_SECONDS, ctx);
    expect(s.hook ?? null).toBeNull();
    expect(s.vel.y).toBeGreaterThan(0);
  });
});
