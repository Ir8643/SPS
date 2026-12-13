import { describe, expect, it } from "vitest";
describe("match length", () => {
  it("scales time and target scores, but not ladders or survival modes", async () => {
    const { modeLimits, MODES } = await import("./modes.ts");
    expect(modeLimits("tdm")).toEqual({ scoreLimit: MODES.tdm.scoreLimit, timeLimit: MODES.tdm.timeLimit });
    expect(modeLimits("tdm", "short")).toEqual({ scoreLimit: 20, timeLimit: 240 });
    expect(modeLimits("tdm", "long")).toEqual({ scoreLimit: 60, timeLimit: 720 });
    expect(modeLimits("elimination", "short").scoreLimit).toBe(2);
    expect(modeLimits("gungame", "short").scoreLimit).toBe(MODES.gungame.scoreLimit);
    expect(modeLimits("oneshot", "long").scoreLimit).toBe(MODES.oneshot.scoreLimit);
    expect(modeLimits("range", "short").timeLimit).toBe(MODES.range.timeLimit);
  });
});

describe("mode groups", () => {
  it("list every mode exactly once", async () => {
    const { MODE_GROUPS, MODE_IDS } = await import("./modes.ts");
    const listed = MODE_GROUPS.flatMap((g) => g.modes);
    expect([...listed].sort()).toEqual([...MODE_IDS].sort());
  });
});
