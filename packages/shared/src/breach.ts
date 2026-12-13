import type { GameMap } from "./map.ts";
import { clear } from "./hotzone.ts";

/**
 * Breach: round-based, no respawns. One team attacks and must plant a charge at site A or B;
 * the other defends and can defuse it. Sides swap every round.
 */
export const BREACH = {
  siteRadius: 3,
  /** Seconds of holding use inside a site to plant. */
  plantTime: 3.5,
  /** Seconds of holding use next to the charge to defuse. */
  defuseTime: 6,
  /** How close a defender must be to the charge. */
  defuseReach: 2.5,
  /** Seconds from plant to blast. */
  fuse: 35,
  blastRadius: 10,
  blastDamage: 500,
  /** Seconds for the attackers to plant. */
  roundTime: 90,
  plantScore: 100,
  defuseScore: 150,
} as const;

export interface BreachSite { x: number; z: number; r: number; label: "A" | "B" }

export interface BreachState {
  /** The attacking team this round. */
  attack: number;
  sites: BreachSite[];
  /** The planted charge, with seconds left on the fuse. */
  bomb?: { x: number; y: number; z: number; left: number; site: "A" | "B" };
  /** Players planting or defusing right now, with progress 0..1. */
  act?: Array<{ id: string; kind: "plant" | "defuse"; t: number }>;
}

/** Team 0 attacks in round 1, then sides swap every round. */
export const attackersIn = (round: number) => (Math.max(1, round) - 1) % 2;

/**
 * Two sites on the line across the middle (square to the spawn axis), mirrored through the
 * centre, so both are the same distance from either spawn and swapping sides stays fair.
 */
export function breachSites(map: GameMap): BreachSite[] {
  const r = BREACH.siteRadius;
  const mean = (pts: ReadonlyArray<{ x: number; z: number }>) => ({ x: pts.reduce((s, p) => s + p.x, 0) / Math.max(1, pts.length), z: pts.reduce((s, p) => s + p.z, 0) / Math.max(1, pts.length) });
  const s0 = mean(map.spawns[0] ?? []), s1 = mean(map.spawns[1] ?? []);
  const al = Math.hypot(s0.x - s1.x, s0.z - s1.z) || 1;
  const ux = (s0.x - s1.x) / al, uz = (s0.z - s1.z) / al;
  // Across: perpendicular to the spawn axis.
  const px = -uz, pz = ux;
  const want = map.half * 0.55;
  let best: { x: number; z: number } | null = null;
  search: for (let ring = 0; ring <= 12; ring++) {
    const steps = Math.max(1, ring * 8);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      // Stay close to the centre line so neither team is nearer.
      const along = Math.sin(a) * ring * 0.6, across = want + Math.cos(a) * ring * 1.2;
      const x = px * across + ux * along, z = pz * across + uz * along;
      if (Math.abs(along) > 1.5) continue;
      if (clear(map, x, z, r) && clear(map, -x, -z, r)) { best = { x, z }; break search; }
    }
  }
  best ??= { x: px * want, z: pz * want };
  const x = Math.round(best.x * 10) / 10, z = Math.round(best.z * 10) / 10;
  return [
    { x, z, r, label: "A" },
    { x: -x || 0, z: -z || 0, r, label: "B" },
  ];
}

/** Which site, if any, a point stands in. */
export function siteAt(sites: readonly BreachSite[], x: number, z: number): BreachSite | null {
  return sites.find((s) => Math.hypot(s.x - x, s.z - z) < s.r) ?? null;
}
