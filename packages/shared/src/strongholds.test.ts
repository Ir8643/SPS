import { describe, expect, it } from "vitest";
import { MAPS, MAP_IDS, STRONGHOLD, stepFlag, strongholdPoints, type FlagState } from "./index.ts";

const flag = (): FlagState => ({ x: 0, z: 0, r: STRONGHOLD.radius, label: "B", owner: -1, prog: 0, contested: false });
const run = (f: FlagState, teams: number[], seconds: number) => {
  const out: string[] = [];
  for (let t = 0; t < seconds * 60; t++) { const r = stepFlag(f, teams, 1 / 60); if (r) out.push(r); }
  return out;
};

describe("strongholds", () => {
  it("places A, B and C apart on every map, A on team 0's side", () => {
    for (const id of MAP_IDS) {
      const map = MAPS[id];
      const [a, b, c] = strongholdPoints(map);
      expect([a!.label, b!.label, c!.label]).toEqual(["A", "B", "C"]);
      for (const [p, q] of [[a, b], [b, c], [a, c]] as const) expect(Math.hypot(p!.x - q!.x, p!.z - q!.z), id).toBeGreaterThan(STRONGHOLD.radius * 2.5);
      const d = (p: { x: number; z: number }, s: { x: number; z: number }[]) => Math.min(...s.map((v) => Math.hypot(v.x - p.x, v.z - p.z)));
      expect(d(a!, map.spawns[0]!), id).toBeLessThan(d(a!, map.spawns[1]!));
      expect(d(c!, map.spawns[1]!), id).toBeLessThan(d(c!, map.spawns[0]!));
    }
  });

  it("one player captures a neutral point in capSeconds", () => {
    const f = flag();
    expect(run(f, [0], STRONGHOLD.capSeconds - 0.2)).toEqual([]);
    expect(run(f, [0], 0.4)).toEqual(["captured"]);
    expect(f.owner).toBe(0);
  });

  it("more players capture faster", () => {
    const f = flag();
    expect(run(f, [1, 1, 1], STRONGHOLD.capSeconds / 2 + 0.1)).toEqual(["captured"]);
    expect(f.owner).toBe(1);
  });

  it("taking an enemy point neutralizes it first, then captures", () => {
    const f = flag();
    run(f, [1], STRONGHOLD.capSeconds + 0.1);
    expect(run(f, [0], STRONGHOLD.capSeconds * 2 + 0.2)).toEqual(["neutral", "captured"]);
    expect(f.owner).toBe(0);
  });

  it("contested points do not move", () => {
    const f = flag();
    run(f, [0], 2);
    const p = f.prog;
    run(f, [0, 1], 3);
    expect(f.prog).toBe(p);
    expect(f.contested).toBe(true);
  });

  it("an abandoned half-capture drifts back", () => {
    const f = flag();
    run(f, [0], 2);
    run(f, [], 10);
    expect(f.prog).toBe(0);
  });
});
