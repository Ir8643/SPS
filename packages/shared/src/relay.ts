import type { GameMap } from "./map.ts";
import { strongholdPoints } from "./strongholds.ts";

/** Relay: each team has a beacon at its base. Carry the enemy beacon home while yours is still there. */
export const RELAY = {
  /** How close (metres, flat) a player must get to touch a beacon. */
  reach: 1.6,
  /** Height window for a touch, so a beacon on the floor below a catwalk is not grabbed through it. */
  reachY: 2,
  /** Radius of the capture ring at each base. */
  baseRadius: 2.4,
  /** A dropped beacon goes home on its own after this long. */
  resetTime: 20,
  captureScore: 300,
  grabScore: 50,
  returnScore: 100,
  /** Bonus for killing the enemy who carries your beacon. */
  carrierKillScore: 100,
} as const;

export interface BeaconState {
  /** The team that owns this beacon and defends it. */
  team: number;
  home: { x: number; z: number };
  p: [number, number, number];
  /** Player id carrying it, or null. */
  carrier: string | null;
  /** Seconds left before a dropped beacon goes home; 0 when it is home or carried. */
  dropped: number;
}

export interface RelayPlayer { id: string; team: number; alive: boolean; x: number; y: number; z: number }
export type BeaconEvent = { kind: "grab" | "drop" | "return" | "capture" | "reset"; team: number; by?: string };

export const beaconHome = (b: BeaconState) => b.carrier === null && b.dropped === 0;

/** Team 0's base sits on its side of the map, team 1's on the other, on open ground. */
export function relayBases(map: GameMap): [{ x: number; z: number }, { x: number; z: number }] {
  const pts = strongholdPoints(map);
  const a = pts.find((p) => p.label === "A")!, c = pts.find((p) => p.label === "C")!;
  return [{ x: a.x, z: a.z }, { x: c.x, z: c.z }];
}

export function newBeacons(map: GameMap): BeaconState[] {
  return relayBases(map).map((h, team) => ({ team, home: h, p: [h.x, 0, h.z] as [number, number, number], carrier: null, dropped: 0 }));
}

function sendHome(b: BeaconState) {
  b.carrier = null;
  b.dropped = 0;
  b.p = [b.home.x, 0, b.home.z];
}

/** One step of both beacons. Returns what happened, for scores and callouts. */
export function stepBeacons(beacons: BeaconState[], players: readonly RelayPlayer[], dt: number): BeaconEvent[] {
  const out: BeaconEvent[] = [];
  for (const b of beacons) {
    if (b.carrier !== null) {
      const c = players.find((p) => p.id === b.carrier);
      if (!c || !c.alive) {
        out.push({ kind: "drop", team: b.team, by: b.carrier });
        b.carrier = null;
        b.dropped = RELAY.resetTime;
        b.p = [b.p[0], Math.max(0, b.p[1]), b.p[2]];
        continue;
      }
      b.p = [c.x, c.y, c.z];
      const own = beacons.find((o) => o.team === c.team);
      const base = own?.home;
      if (own && base && beaconHome(own) && Math.hypot(c.x - base.x, c.z - base.z) < RELAY.baseRadius && Math.abs(c.y) < RELAY.reachY + 1) {
        out.push({ kind: "capture", team: b.team, by: c.id });
        sendHome(b);
      }
      continue;
    }
    if (b.dropped > 0) {
      b.dropped = Math.max(0, b.dropped - dt);
      if (b.dropped === 0) { sendHome(b); out.push({ kind: "reset", team: b.team }); continue; }
    }
    let best: RelayPlayer | null = null, bd: number = RELAY.reach;
    for (const p of players) {
      if (!p.alive || Math.abs(p.y - b.p[1]) > RELAY.reachY) continue;
      const d = Math.hypot(p.x - b.p[0], p.z - b.p[2]);
      // At home a friendly touch does nothing, so only enemies count there.
      if (d < bd && (p.team !== b.team || b.dropped > 0)) { bd = d; best = p; }
    }
    if (!best) continue;
    if (best.team !== b.team) {
      b.carrier = best.id;
      b.dropped = 0;
      b.p = [best.x, best.y, best.z];
      out.push({ kind: "grab", team: b.team, by: best.id });
    } else {
      sendHome(b);
      out.push({ kind: "return", team: b.team, by: best.id });
    }
  }
  return out;
}
