import { describe, expect, it } from "vitest";
import {
  MOVE, TICK_SECONDS, emptyInput, newMoveState, stepMovement,
  type Box, type MoveContext, type MoveState, type PlayerInput,
} from "./index.ts";

const ctx = (boxes: Box[] = []): MoveContext => ({ boxes, speedMult: 1, ads: false, canMove: true });
const start = () => newMoveState({ x: 0, y: 0, z: 0 });

function run(inputs: (i: number) => Partial<PlayerInput>, ticks: number, s: MoveState = start(), c = ctx()): MoveState {
  for (let i = 0; i < ticks; i++) s = stepMovement(s, { ...emptyInput(i), ...inputs(i) }, TICK_SECONDS, c);
  return s;
}
const speed = (s: MoveState) => Math.hypot(s.vel.x, s.vel.z);

describe("movement", () => {
  it("stays still with no input", () => {
    expect(run(() => ({}), 60).pos).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("walks forward (-Z at yaw 0) at walk speed", () => {
    const s = run(() => ({ forward: 1 }), 60);
    expect(s.pos.z).toBeLessThan(-3);
    expect(speed(s)).toBeCloseTo(MOVE.walkSpeed, 1);
  });

  it("sprints at sprint speed and tac-sprints faster after a double tap", () => {
    const sprint = run(() => ({ forward: 1, sprint: true }), 60);
    expect(speed(sprint)).toBeCloseTo(MOVE.sprintSpeed, 1);
    // tap, release, tap again within the window, then hold
    const tac = run((i) => ({ forward: 1, sprint: i < 3 || i > 6 }), 60);
    expect(speed(tac)).toBeCloseTo(MOVE.tacSprintSpeed, 1);
  });

  it("slides with a speed boost from a sprint and the boost has a cooldown", () => {
    let s = run(() => ({ forward: 1, sprint: true }), 60);
    s = run(() => ({ forward: 1, crouch: true }), 2, s);
    expect(s.slide).toBeGreaterThan(0);
    expect(speed(s)).toBeGreaterThan(MOVE.slideBoostSpeed - 0.6);
    expect(s.slideCd).toBeGreaterThan(0);
  });

  it("slide-hop keeps most of the slide speed in the air", () => {
    let s = run(() => ({ forward: 1, sprint: true }), 60);
    s = run(() => ({ forward: 1, crouch: true }), 6, s);
    const before = speed(s);
    s = run(() => ({ forward: 1, crouch: true, jump: true }), 1, s);
    expect(s.grounded).toBe(false);
    expect(speed(s)).toBeGreaterThan(before * 0.85);
    expect(speed(s)).toBeGreaterThan(MOVE.sprintSpeed);
  });

  it("jumps to the tuned height and lands", () => {
    let peak = 0;
    let s = start();
    for (let i = 0; i < 120; i++) {
      s = stepMovement(s, { ...emptyInput(i), jump: i === 0 }, TICK_SECONDS, ctx());
      peak = Math.max(peak, s.pos.y);
    }
    expect(peak).toBeGreaterThan(MOVE.jumpHeight * 0.9);
    expect(peak).toBeLessThan(MOVE.jumpHeight * 1.1);
    expect(s.grounded).toBe(true);
  });

  it("is stopped by walls", () => {
    const wall: Box = { min: { x: -5, y: 0, z: -3 }, max: { x: 5, y: 3, z: -2 } };
    const s = run(() => ({ forward: 1 }), 120, start(), ctx([wall]));
    expect(s.pos.z).toBeGreaterThanOrEqual(-2 + 0.35 - 1e-6);
  });

  it("can stand on a box and walk off it", () => {
    const box: Box = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 1, z: 1 } };
    let s = newMoveState({ x: 0, y: 1, z: 0 });
    s = run(() => ({}), 10, s, ctx([box]));
    expect(s.pos.y).toBeCloseTo(1, 5);
    expect(s.grounded).toBe(true);
    s = run(() => ({ forward: 1 }), 60, s, ctx([box]));
    expect(s.pos.y).toBe(0);
  });

  it("mantles onto a chest-high ledge", () => {
    const ledge: Box = { min: { x: -3, y: 0, z: -4 }, max: { x: 3, y: 1.6, z: -1 } };
    ledge.min.z = -20;
    const s = run(() => ({ forward: 1, jump: true }), 90, start(), ctx([ledge]));
    expect(s.pos.y).toBeCloseTo(1.6, 2);
    expect(s.pos.z).toBeLessThan(-1);
  });

  it("does not mantle a wall that is too tall", () => {
    const wall: Box = { min: { x: -3, y: 0, z: -4 }, max: { x: 3, y: 3.6, z: -1 } };
    const s = run(() => ({ forward: 1, jump: true }), 90, start(), ctx([wall]));
    expect(s.pos.y).toBeLessThan(0.5);
  });

  it("mantles onto a ledge above head height", () => {
    const ledge: Box = { min: { x: -3, y: 0, z: -20 }, max: { x: 3, y: 2.3, z: -1 } };
    const s = run(() => ({ forward: 1, jump: true }), 120, start(), ctx([ledge]));
    expect(s.pos.y).toBeCloseTo(2.3, 2);
  });

  it("vaults low thin cover while sprinting and keeps speed", () => {
    const cover: Box = { min: { x: -3, y: 0, z: -4.6 }, max: { x: 3, y: 1.0, z: -4 } };
    let vaulted = false;
    let s = start();
    for (let i = 0; i < 120; i++) {
      s = stepMovement(s, { ...emptyInput(i), forward: 1, sprint: true }, TICK_SECONDS, ctx([cover]));
      if (s.mantle >= 0) vaulted = true;
    }
    expect(vaulted).toBe(true);
    expect(s.pos.z).toBeLessThan(-6);
    expect(s.pos.y).toBeCloseTo(0, 3);
    expect(speed(s)).toBeGreaterThan(MOVE.walkSpeed);
  });

  it("does not vault deep cover; it stops against it", () => {
    const block: Box = { min: { x: -3, y: 0, z: -9 }, max: { x: 3, y: 1.0, z: -4 } };
    const s = run(() => ({ forward: 1, sprint: true }), 120, start(), ctx([block]));
    expect(s.pos.z).toBeGreaterThan(-4);
  });

  it("is deterministic", () => {
    const f = (i: number) => ({ forward: 1, right: 0.3, sprint: true, jump: i % 40 === 0, crouch: i % 70 > 60, yaw: i * 0.01 });
    expect(run(f, 300)).toEqual(run(f, 300));
  });
});
