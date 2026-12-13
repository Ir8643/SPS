import { describe, expect, it } from "vitest";
import { MAPS, RELAY, beaconHome, newBeacons, stepBeacons, type RelayPlayer } from "./index.ts";

const map = MAPS[Object.keys(MAPS)[0] as keyof typeof MAPS];
const at = (id: string, team: number, x: number, z: number, alive = true): RelayPlayer => ({ id, team, alive, x, y: 0, z });

describe("relay", () => {
  it("puts each base on its own team's side", () => {
    const [b0, b1] = newBeacons(map);
    const d = (p: { x: number; z: number }, s: { x: number; z: number }[]) => Math.min(...s.map((v) => Math.hypot(v.x - p.x, v.z - p.z)));
    expect(d(b0!.home, map.spawns[0]!)).toBeLessThan(d(b0!.home, map.spawns[1]!));
    expect(d(b1!.home, map.spawns[1]!)).toBeLessThan(d(b1!.home, map.spawns[0]!));
  });

  it("an enemy grabs, carries home and captures while their own beacon is home", () => {
    const bs = newBeacons(map);
    const [b0, b1] = bs as [typeof bs[0], typeof bs[0]];
    expect(stepBeacons(bs, [at("a", 0, b0.home.x, b0.home.z)], 0.1)).toEqual([]);
    expect(stepBeacons(bs, [at("a", 0, b1.home.x, b1.home.z)], 0.1)).toEqual([{ kind: "grab", team: 1, by: "a" }]);
    expect(b1.carrier).toBe("a");
    expect(stepBeacons(bs, [at("a", 0, b0.home.x + 0.5, b0.home.z)], 0.1)).toEqual([{ kind: "capture", team: 1, by: "a" }]);
    expect(beaconHome(b1)).toBe(true);
  });

  it("no capture while your own beacon is away", () => {
    const bs = newBeacons(map);
    const [b0, b1] = bs as [typeof bs[0], typeof bs[0]];
    stepBeacons(bs, [at("a", 0, b1.home.x, b1.home.z), at("b", 1, b0.home.x, b0.home.z)], 0.1);
    expect(b0.carrier).toBe("b");
    expect(stepBeacons(bs, [at("a", 0, b0.home.x, b0.home.z), at("b", 1, 0, 0)], 0.1)).toEqual([]);
  });

  it("drops on death, a teammate returns it, and it resets on its own", () => {
    const bs = newBeacons(map);
    const b1 = bs[1]!;
    stepBeacons(bs, [at("a", 0, b1.home.x, b1.home.z)], 0.1);
    stepBeacons(bs, [at("a", 0, 3, 3)], 0.1);
    expect(stepBeacons(bs, [at("a", 0, 3, 3, false)], 0.1)).toEqual([{ kind: "drop", team: 1, by: "a" }]);
    expect(b1.dropped).toBe(RELAY.resetTime);
    expect(stepBeacons(bs, [at("c", 1, 3.5, 3)], 0.1)).toEqual([{ kind: "return", team: 1, by: "c" }]);
    expect(beaconHome(b1)).toBe(true);
    stepBeacons(bs, [at("a", 0, b1.home.x, b1.home.z)], 0.1);
    stepBeacons(bs, [at("a", 0, 3, 3, false)], 0.1);
    const evs = [];
    for (let i = 0; i < RELAY.resetTime * 10 + 2; i++) evs.push(...stepBeacons(bs, [], 0.1));
    expect(evs).toEqual([{ kind: "reset", team: 1 }]);
  });
});
