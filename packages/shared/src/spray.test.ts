import { describe, expect, it } from "vitest";
import { sprayHit, SPRAY } from "./spray.ts";

const wall = { min: { x: 2, y: 0, z: -3 }, max: { x: 3, y: 3, z: 3 } };

describe("sprayHit", () => {
  it("lands on the wall face that looks back at the sprayer", () => {
    const hit = sprayHit({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, [wall]);
    expect(hit).not.toBeNull();
    expect(hit!.at.x).toBeCloseTo(2);
    expect(hit!.n).toEqual({ x: -1, y: 0, z: 0 });
  });
  it("hits the floor when looking down", () => {
    const d = { x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 };
    const hit = sprayHit({ x: 0, y: 1.5, z: 0 }, d, []);
    expect(hit!.n).toEqual({ x: 0, y: 1, z: 0 });
    expect(hit!.at.z).toBeCloseTo(1.5);
  });
  it("misses when nothing is within reach", () => {
    expect(sprayHit({ x: -SPRAY.reach - 2, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, [wall])).toBeNull();
    expect(sprayHit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1, z: 0 }, [wall])).toBeNull();
  });
});
