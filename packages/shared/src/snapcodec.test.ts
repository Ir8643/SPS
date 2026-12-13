import { describe, expect, it } from "vitest";
import { decodeFrame, decodePlayers, encodeFrame, encodePlayers } from "./snapcodec.ts";
import type { NetPlayer } from "./protocol.ts";

const mk = (i: number): NetPlayer => ({
  id: `p${i}`, pos: { x: -28.37 + i, y: 1.234, z: 25.5 - i }, yaw: -2.5 + i, pitch: -0.4 + i * 0.1, hp: 150 - i * 20, alive: i !== 3, team: i % 2,
  weapon: i % 2 ? "hornet" : "vanta", crouch: i === 1, slide: i === 2, ads: i === 4, kills: i * 3, deaths: i, score: i * 100, level: i, ping: 40 + i, loud: i === 5, zip: i === 3, quiet: i === 2,
});

describe("snapshot codec", () => {
  it("round-trips six players within quantization and stays under 200 bytes", () => {
    const players = [0, 1, 2, 3, 4, 5].map(mk);
    const bin = encodePlayers(players, (id) => Number(id.slice(1)));
    expect(bin.length).toBeLessThan(200);
    const back = decodePlayers(bin, (s) => `p${s}`);
    expect(back).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      const a = players[i]!, b = back[i]!;
      expect(b.id).toBe(a.id);
      expect(Math.abs(b.pos.x - a.pos.x)).toBeLessThan(0.006);
      expect(Math.abs(b.pos.z - a.pos.z)).toBeLessThan(0.006);
      const dy = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
      expect(Math.abs(dy)).toBeLessThan(0.001);
      expect(Math.abs(b.pitch - a.pitch)).toBeLessThan(0.001);
      expect({ ...b, pos: 0, yaw: 0, pitch: 0 }).toEqual({ ...a, pos: 0, yaw: 0, pitch: 0 });
    }
  });

  it("wraps the rest of the snapshot as JSON", () => {
    const bin = encodePlayers([mk(0)], () => 0);
    const frame = encodeFrame({ t: "snap", tick: 99 }, bin);
    const { rest, players } = decodeFrame(frame.buffer as ArrayBuffer);
    expect(rest).toEqual({ t: "snap", tick: 99 });
    expect(decodePlayers(players, () => "p0")[0]!.hp).toBe(150);
  });
});
