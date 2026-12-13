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

describe("bot traversal", () => {
  it("on Highwire, a roaming bot takes a launch pad up and rides a zipline", async () => {
    const { MAPS, TICK_SECONDS, newMoveState, stepMovement } = await import("@sps/shared");
    const { botThink, newBrain } = await import("./bots.ts");
    const { newPlayer } = await import("./player.ts");
    const map = MAPS.highwire;
    let best = { high: 0, zip: false };
    // A few seeds: bots pick pads at random, so check that some do.
    for (let seed = 1; seed <= 6 && !(best.high >= 7 && best.zip); seed++) {
      const bot = newPlayer("b" + seed, "Bot", 0, null, newBrain(seed), 0);
      bot.alive = true;
      bot.move = newMoveState({ ...map.spawns[0]![seed % 6]! });
      const ctx = { boxes: map.boxes, pads: map.pads, zips: map.zips, speedMult: 1, ads: false, canMove: true };
      for (let t = 0; t < 60 * 90; t++) {
        const input = botThink(bot, bot.bot!, [bot], map, t, true);
        bot.lastInput = input;
        bot.move = stepMovement(bot.move, input, TICK_SECONDS, ctx);
        if (bot.move.pos.y >= 6.9 && bot.move.grounded) best.high = 7;
        if (bot.move.zip >= 0) best.zip = true;
        if (best.high >= 7 && best.zip) break;
      }
    }
    expect(best.high).toBeGreaterThanOrEqual(7);
    expect(best.zip).toBe(true);
  });
});

describe("bot weapons", () => {
  it("draws the knife when the gun is empty with nothing in reserve", async () => {
    const { MAPS, newMoveState, newWeaponState } = await import("@sps/shared");
    const { botThink, newBrain } = await import("./bots.ts");
    const { newPlayer } = await import("./player.ts");
    const map = MAPS.yard;
    const bot = newPlayer("b", "Bot", 0, null, newBrain(3), 0);
    bot.alive = true;
    bot.move = newMoveState({ ...map.spawns[0]![0]! });
    bot.weapon = newWeaponState(["warden", "knife"]);
    bot.weapon.ammo = [1, 0];
    bot.weapon.reserve = [0, 0];
    expect(botThink(bot, bot.bot!, [bot], map, 1, false).slot).toBe(0);
    bot.weapon.ammo = [0, 0];
    expect(botThink(bot, bot.bot!, [bot], map, 2, false).slot).toBe(1);
  });
});
