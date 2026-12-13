import { describe, expect, it } from "vitest";
import {
  PLAYER, TICK_SECONDS, WEAPONS, closeTtk, emptyInput, newWeaponState, stepWeapon, traceShot, weapon,
  type WeaponId,
} from "./index.ts";

describe("roster", () => {
  it("matches the design doc close-range TTKs", () => {
    const expected: Partial<Record<WeaponId, number>> = { vanta: 375, kestrel: 387, tallis: 327, wisp: 333, hornet: 327, ratchet: 379, bulwark: 369, grinder: 343 };
    for (const [id, ms] of Object.entries(expected)) expect(Math.round(closeTtk(weapon(id as WeaponId)))).toBe(ms);
  });
  it("has 18 guns plus the knife", () => {
    expect(Object.keys(WEAPONS).length).toBe(20);
  });
});

describe("stepWeapon", () => {
  const fire = (ws = newWeaponState(["vanta", "hammer"]), ticks = 60, extra = {}) => {
    let shots = 0;
    for (let i = 0; i < ticks; i++) shots += stepWeapon(ws, { ...emptyInput(i), fire: true, ...extra }, TICK_SECONDS, false, true).shots;
    return { ws, shots };
  };

  it("fires an auto rifle at its fire rate", () => {
    const { shots } = fire(newWeaponState(["vanta", "hammer"]), 60);
    // ~0.3 s swap-in, then 800 rpm for the remaining ~0.7 s
    expect(shots).toBeGreaterThanOrEqual(9);
    expect(shots).toBeLessThanOrEqual(12);
  });

  it("fires a semi-auto once per trigger pull", () => {
    const { shots } = fire(newWeaponState(["lantern", "hammer"]), 60);
    expect(shots).toBe(1);
  });

  it("reloads from reserve after emptying", () => {
    const ws = newWeaponState(["wisp", "hammer"]);
    fire(ws, 200);
    for (let i = 0; i < 200; i++) stepWeapon(ws, emptyInput(i), TICK_SECONDS, false, true);
    expect(ws.ammo[0]).toBe(32);
    expect(ws.reserve[0]).toBeLessThan(128);
  });

  it("cannot fire while sprinting", () => {
    const ws = newWeaponState(["vanta", "hammer"]);
    let shots = 0;
    for (let i = 0; i < 60; i++) shots += stepWeapon(ws, { ...emptyInput(i), fire: true }, TICK_SECONDS, true, true).shots;
    expect(shots).toBe(0);
  });
});

describe("traceShot", () => {
  const target = { id: "t", pos: { x: 0, y: 0, z: -10 }, height: 1.8 };
  it("hits the head", () => {
    const hit = traceShot({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: -1 }, [target], [], 100);
    expect(hit.id).toBe("t");
    expect(hit.zone).toBe("head");
  });
  it("is blocked by cover", () => {
    const wall = { min: { x: -2, y: 0, z: -5 }, max: { x: 2, y: 3, z: -4 } };
    const hit = traceShot({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, [target], [wall], 100);
    expect(hit.id).toBeNull();
  });
});

describe("Warden .357", () => {
  it("kills in three body shots up close and two headshots", () => {
    const w = weapon("warden");
    expect(w.damage[0] * 2).toBeLessThan(150);
    expect(w.damage[0] * 3).toBeGreaterThanOrEqual(150);
    expect(w.damage[0] * w.headMult * 2).toBeGreaterThanOrEqual(150);
  });
});

describe("Sable 14", () => {
  it("kills in four body shots up close and kicks less than the Lantern", () => {
    const s = weapon("sable"), l = weapon("lantern");
    expect(Math.ceil(PLAYER.maxHealth / s.damage[0])).toBe(4);
    expect(s.kick).toBeLessThan(l.kick);
    expect(s.rpm).toBeGreaterThan(l.rpm);
  });
});
