import { describe, expect, it } from "vitest";
import { SKILL } from "./bots.ts";

describe("bot difficulty", () => {
  it("gets sharper from easy to hard", () => {
    expect(SKILL.easy.react).toBeGreaterThan(SKILL.normal.react);
    expect(SKILL.normal.react).toBeGreaterThan(SKILL.hard.react);
    expect(SKILL.easy.err).toBeGreaterThan(SKILL.hard.err);
    expect(SKILL.hard.turn).toBeGreaterThan(SKILL.easy.turn);
    expect(SKILL.hard.sight).toBeGreaterThan(SKILL.easy.sight);
  });
});
