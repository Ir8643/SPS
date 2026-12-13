import { describe, expect, it } from "vitest";
import { DROP, droppable, dropsOn, nearestDrop } from "./index.ts";

describe("weapon drops", () => {
  it("only in loadout modes", () => {
    expect(dropsOn("tdm")).toBe(true);
    expect(dropsOn("strongholds")).toBe(true);
    expect(dropsOn("gungame")).toBe(false);
    expect(dropsOn("oneshot")).toBe(false);
    expect(dropsOn("tdm", "snipers")).toBe(false);
  });

  it("never drops knives", () => {
    expect(droppable("knife")).toBe(false);
    expect(droppable("vanta")).toBe(true);
  });

  it("finds the nearest drop on the same floor", () => {
    const drops = [
      { id: 1, p: [1, 0, 0] as [number, number, number] },
      { id: 2, p: [0.5, 0, 0] as [number, number, number] },
      { id: 3, p: [0, 4, 0] as [number, number, number] },
      { id: 4, p: [DROP.reach + 1, 0, 0] as [number, number, number] },
    ];
    expect(nearestDrop(drops, { x: 0, y: 0, z: 0 })?.id).toBe(2);
    expect(nearestDrop(drops, { x: 0, y: 4, z: 0 })?.id).toBe(3);
    expect(nearestDrop(drops, { x: 10, y: 0, z: 10 })).toBe(null);
  });
});
