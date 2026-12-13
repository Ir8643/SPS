import { describe, expect, it } from "vitest";
import { GEAR, MAPS, smokeBlocks, stepProjectile, throwFrom, TICK_SECONDS } from "./index.ts";

const eye = { x: 0, y: 1.6, z: 0 };
const flat = (seconds: number, gear: Parameters<typeof throwFrom>[1], dir = { x: 0, y: 0, z: -1 }) => {
  const p = throwFrom(1, gear, "a", 0, eye, dir, { x: 0, y: 0, z: 0 });
  let landedAt = -1;
  for (let t = 0; t < seconds; t += TICK_SECONDS) if (stepProjectile(p, TICK_SECONDS, []) && landedAt < 0) landedAt = t;
  return { p, landedAt };
};

describe("gear", () => {
  it("a grenade arcs forward and comes to rest on the ground", () => {
    const { p } = flat(4, "shard");
    expect(p.pos.z).toBeLessThan(-8);
    expect(p.pos.y).toBeLessThan(0.2);
    expect(Math.hypot(p.vel.x, p.vel.z)).toBeLessThan(0.5);
  });
  it("a limpet sticks to the first wall it hits", () => {
    const wall = [{ min: { x: -5, y: 0, z: -4 }, max: { x: 5, y: 5, z: -3 } }];
    const p = throwFrom(1, "limpet", "a", 0, eye, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 });
    let stuck = false;
    for (let i = 0; i < 120 && !stuck; i++) stuck = stepProjectile(p, TICK_SECONDS, wall);
    expect(stuck).toBe(true);
    expect(p.pos.z).toBeGreaterThan(-3.2);
    for (let i = 0; i < 60; i++) stepProjectile(p, TICK_SECONDS, wall);
    expect(p.pos.y).toBeGreaterThan(0.5);
  });
  it("traps land and stop where they fall", () => {
    const { p, landedAt } = flat(3, "snare");
    expect(landedAt).toBeGreaterThan(0);
    expect(p.landed).toBe(true);
    expect(p.vel).toEqual({ x: 0, y: 0, z: 0 });
  });
  it("smoke blocks sight through its middle but not around it", () => {
    const cloud = [{ at: { x: 0, y: 1.5, z: 0 }, radius: GEAR.fog.smoke!.radius, until: 10 }];
    expect(smokeBlocks({ x: -10, y: 1.5, z: 0 }, { x: 10, y: 1.5, z: 0 }, cloud)).toBe(true);
    expect(smokeBlocks({ x: -10, y: 1.5, z: 9 }, { x: 10, y: 1.5, z: 9 }, cloud)).toBe(false);
  });
  it("hazard zones sit on open ground", () => {
    for (const map of Object.values(MAPS)) for (const z of map.zones ?? []) expect(z.max.x).toBeGreaterThan(z.min.x);
  });
});

describe("talon knife", () => {
  it("is a lethal that sticks and kills on impact", async () => {
    const { GEAR, LETHAL_IDS } = await import("./index.ts");
    expect(LETHAL_IDS).toContain("talon");
    expect(GEAR.talon.sticks).toBe(true);
    expect(GEAR.talon.impact!.damage).toBeGreaterThan(300);
  });

  it("finds where a segment enters a box", async () => {
    const { segmentHitsBox } = await import("./index.ts");
    const min = { x: -0.5, y: 0, z: -0.5 }, max = { x: 0.5, y: 1.8, z: 0.5 };
    expect(segmentHitsBox({ x: -2, y: 1, z: 0 }, { x: 2, y: 1, z: 0 }, min, max)).toBeCloseTo(0.375, 3);
    expect(segmentHitsBox({ x: -2, y: 3, z: 0 }, { x: 2, y: 3, z: 0 }, min, max)).toBe(null);
    expect(segmentHitsBox({ x: -2, y: 1, z: 0 }, { x: -1, y: 1, z: 0 }, min, max)).toBe(null);
    expect(segmentHitsBox({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, min, max)).toBe(0);
  });
});
