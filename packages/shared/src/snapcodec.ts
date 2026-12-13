import { WEAPONS, type WeaponId } from "./weapons.ts";
import type { NetPlayer } from "./protocol.ts";

/**
 * Compact binary encoding for the player list in snapshots (22 bytes a player).
 * Positions in centimetres (int16), angles quantized to 16 bits; ids sent as a small per-match slot.
 * Frame layout: [u8 version][u32 json length][json: rest of the snapshot][player records].
 */
export const SNAP_VERSION = 1;
const RECORD = 22;
const WEAPON_LIST = Object.keys(WEAPONS) as WeaponId[];
const WEAPON_INDEX = new Map(WEAPON_LIST.map((w, i) => [w, i]));
const TAU = Math.PI * 2;
// Both browsers and Workers have these; declared here because shared code builds without DOM types.
declare const TextEncoder: { new (): { encode(s: string): Uint8Array } };
declare const TextDecoder: { new (): { decode(b: Uint8Array): string } };

const F_ALIVE = 1, F_CROUCH = 2, F_SLIDE = 4, F_ADS = 8, F_LOUD = 16, F_TEAM1 = 32, F_ZIP = 64, F_QUIET = 128;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

export function encodePlayers(players: NetPlayer[], slotOf: (id: string) => number): Uint8Array {
  const buf = new Uint8Array(1 + players.length * RECORD);
  const dv = new DataView(buf.buffer);
  dv.setUint8(0, players.length);
  let o = 1;
  for (const p of players) {
    dv.setUint8(o, slotOf(p.id)); o += 1;
    dv.setInt16(o, clamp(p.pos.x * 100, -32768, 32767)); o += 2;
    dv.setInt16(o, clamp(p.pos.y * 100, -32768, 32767)); o += 2;
    dv.setInt16(o, clamp(p.pos.z * 100, -32768, 32767)); o += 2;
    const yaw = ((p.yaw % TAU) + TAU) % TAU;
    dv.setUint16(o, clamp((yaw / TAU) * 65535, 0, 65535)); o += 2;
    dv.setInt16(o, clamp((p.pitch / (Math.PI / 2)) * 32767, -32767, 32767)); o += 2;
    // Two bytes: a Juggernaut has more than 255 health.
    dv.setUint16(o, clamp(p.hp, 0, 65535)); o += 2;
    dv.setUint8(o, (p.alive ? F_ALIVE : 0) | (p.crouch ? F_CROUCH : 0) | (p.slide ? F_SLIDE : 0) | (p.ads ? F_ADS : 0) | (p.loud ? F_LOUD : 0) | (p.team === 1 ? F_TEAM1 : 0) | (p.zip ? F_ZIP : 0) | (p.quiet ? F_QUIET : 0)); o += 1;
    dv.setUint8(o, WEAPON_INDEX.get(p.weapon) ?? 0); o += 1;
    dv.setUint8(o, clamp(p.kills, 0, 255)); o += 1;
    dv.setUint8(o, clamp(p.deaths, 0, 255)); o += 1;
    dv.setUint16(o, clamp(p.score, 0, 65535)); o += 2;
    dv.setUint8(o, clamp(p.level, 0, 255)); o += 1;
    dv.setUint16(o, clamp(p.ping, 0, 65535)); o += 2;
  }
  return buf;
}

export function decodePlayers(buf: Uint8Array, idOf: (slot: number) => string): NetPlayer[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = dv.getUint8(0);
  const out: NetPlayer[] = [];
  let o = 1;
  for (let i = 0; i < n; i++) {
    const slot = dv.getUint8(o); o += 1;
    const x = dv.getInt16(o) / 100; o += 2;
    const y = dv.getInt16(o) / 100; o += 2;
    const z = dv.getInt16(o) / 100; o += 2;
    const yaw = (dv.getUint16(o) / 65535) * TAU; o += 2;
    const pitch = (dv.getInt16(o) / 32767) * (Math.PI / 2); o += 2;
    const hp = dv.getUint16(o); o += 2;
    const f = dv.getUint8(o); o += 1;
    const weapon = WEAPON_LIST[dv.getUint8(o)] ?? WEAPON_LIST[0]!; o += 1;
    const kills = dv.getUint8(o); o += 1;
    const deaths = dv.getUint8(o); o += 1;
    const score = dv.getUint16(o); o += 2;
    const level = dv.getUint8(o); o += 1;
    const ping = dv.getUint16(o); o += 2;
    out.push({
      id: idOf(slot), pos: { x, y, z }, yaw, pitch, hp, alive: !!(f & F_ALIVE), team: f & F_TEAM1 ? 1 : 0, weapon,
      crouch: !!(f & F_CROUCH), slide: !!(f & F_SLIDE), ads: !!(f & F_ADS), kills, deaths, score, level, ping, loud: !!(f & F_LOUD), zip: !!(f & F_ZIP), quiet: !!(f & F_QUIET),
    });
  }
  return out;
}

/** Whole frame: JSON for the rest of the snapshot, binary for players. */
export function encodeFrame(rest: unknown, players: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(rest));
  const out = new Uint8Array(5 + json.length + players.length);
  out[0] = SNAP_VERSION;
  new DataView(out.buffer).setUint32(1, json.length);
  out.set(json, 5);
  out.set(players, 5 + json.length);
  return out;
}

export function decodeFrame(data: ArrayBuffer): { rest: unknown; players: Uint8Array } {
  const u8 = new Uint8Array(data);
  const len = new DataView(data).getUint32(1);
  const rest = JSON.parse(new TextDecoder().decode(u8.subarray(5, 5 + len)));
  return { rest, players: u8.subarray(5 + len) };
}
