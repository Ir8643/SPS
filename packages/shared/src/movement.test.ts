import { describe, expect, it } from "vitest";
import { MOVE, TICK_SECONDS, stepMovement, type MoveInput, type MoveState } from "./index.ts";

const idle: MoveInput = { wishX: 0, wishZ: 0, sprint: false, crouch: false, jump: false };
const start: MoveState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, grounded: true };

function run(input: MoveInput, ticks: number, s = start): MoveState {
  for (let i = 0; i < ticks; i++) s = stepMovement(s, input, TICK_SECONDS);
  return s;
}

describe("stepMovement", () => {
  it("stays still with no input", () => {
    expect(run(idle, 60).pos).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("reaches but does not exceed walk speed", () => {
    const s = run({ ...idle, wishZ: 1 }, 60);
    const speed = Math.hypot(s.vel.x, s.vel.z);
    expect(speed).toBeGreaterThan(MOVE.walkSpeed * 0.8);
    expect(speed).toBeLessThanOrEqual(MOVE.walkSpeed + 1e-9);
  });

  it("sprints faster than walking", () => {
    const walk = run({ ...idle, wishZ: 1 }, 60);
    const sprint = run({ ...idle, wishZ: 1, sprint: true }, 60);
    expect(sprint.pos.z).toBeGreaterThan(walk.pos.z);
  });

  it("jumps to roughly the tuned height and lands", () => {
    let s = stepMovement(start, { ...idle, jump: true }, TICK_SECONDS);
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      s = stepMovement(s, idle, TICK_SECONDS);
      peak = Math.max(peak, s.pos.y);
    }
    expect(peak).toBeGreaterThan(MOVE.jumpHeight * 0.9);
    expect(peak).toBeLessThan(MOVE.jumpHeight * 1.1);
    expect(s.grounded).toBe(true);
  });

  it("is deterministic", () => {
    const input = { ...idle, wishX: 0.3, wishZ: 1, sprint: true };
    expect(run(input, 90)).toEqual(run(input, 90));
  });
});
