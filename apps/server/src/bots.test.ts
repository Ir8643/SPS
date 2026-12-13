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

describe("bot grapple", () => {
  it("a bot with a grapple hooks a tall building ahead and climbs onto it", async () => {
    const { MAPS, newMoveState } = await import("@sps/shared");
    const { botThink, newBrain } = await import("./bots.ts");
    const { newPlayer } = await import("./player.ts");
    const map = MAPS.depot;
    const bot = newPlayer("b", "Bot", 0, null, newBrain(5), 0);
    bot.alive = true;
    bot.tactical = "grapple";
    bot.tacticalN = 2;
    // Eight metres south of the signal tower (roof 5 m), facing it.
    bot.move = newMoveState({ x: -21, y: 0, z: -23.5 });
    bot.lastInput = { ...bot.lastInput, yaw: Math.PI };
    bot.bot!.goal = { x: -21, y: 0, z: -5 };
    bot.bot!.lastPos = { ...bot.move.pos };
    // Find a tick where the bot decides to grapple (it's a random choice).
    let input = botThink(bot, bot.bot!, [bot], map, 100, true);
    for (let t = 101; t < 3000 && !input.tactical; t++) { bot.move = newMoveState({ x: -21, y: 0, z: -23.5 }); bot.bot!.goal = { x: -21, y: 0, z: -5 }; input = botThink(bot, bot.bot!, [bot], map, t, true); }
    expect(input.tactical).toBe(true);
    // Run it like the server: the hook bites, the bot reels up and mantles onto the roof.
    const { TICK_SECONDS, stepMovement } = await import("@sps/shared");
    const ctx = { boxes: map.boxes, pads: map.pads, zips: map.zips, speedMult: 1, ads: false, canMove: true };
    let prevTac = false, top = 0, inp = input;
    for (let t = 0; t < 60 * 4; t++) {
      if (t > 0) inp = botThink(bot, bot.bot!, [bot], map, 101 + t, true);
      const grapple = bot.tacticalN > 0 && inp.tactical && !prevTac;
      const had = !!bot.move.hook;
      bot.move = stepMovement(bot.move, inp, TICK_SECONDS, { ...ctx, grapple });
      if (grapple && !had && bot.move.hook) bot.tacticalN--;
      prevTac = inp.tactical;
      bot.lastInput = inp;
      if (bot.move.grounded) top = Math.max(top, bot.move.pos.y);
    }
    expect(top).toBeGreaterThanOrEqual(4.9);
  });
});

describe("bot relay runs", () => {
  it("on every map, a lone bot walks from its spawn onto the enemy beacon, then carries it home", async () => {
    const { MAPS, MAP_IDS, TICK_SECONDS, newMoveState, stepMovement, relayBases, RELAY } = await import("@sps/shared");
    const { botThink, newBrain } = await import("./bots.ts");
    const { newPlayer } = await import("./player.ts");
    const failed: string[] = [];
    for (const id of MAP_IDS) {
      const map = MAPS[id];
      const [home, away] = relayBases(map);
      const ctx = { boxes: map.boxes, pads: map.pads, zips: map.zips, speedMult: 1, ads: false, canMove: true };
      const run = (from: { x: number; y: number; z: number }, to: { x: number; z: number }, reach: number) => {
        const bot = newPlayer("b", "Bot", 0, null, newBrain(7), 0);
        bot.alive = true;
        bot.move = newMoveState({ ...from });
        for (let t = 0; t < 60 * 60; t++) {
          const input = botThink(bot, bot.bot!, [bot], map, t, true, [], { x: to.x, y: 0, z: to.z, precise: true } as never);
          bot.lastInput = input;
          bot.move = stepMovement(bot.move, input, TICK_SECONDS, ctx);
          if (Math.hypot(bot.move.pos.x - to.x, bot.move.pos.z - to.z) < reach && bot.move.pos.y < 2) return true;
        }
        return false;
      };
      if (!run(map.spawns[0]![0]!, away, RELAY.reach)) failed.push(`${id} grab`);
      if (!run({ x: away.x, y: 0, z: away.z }, home, RELAY.baseRadius)) failed.push(`${id} carry`);
    }
    expect(failed).toEqual([]);
  }, 60000);
});
