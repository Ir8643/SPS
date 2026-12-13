import type { MapId } from "./map.ts";
import type { Vec3 } from "./math.ts";
import type { MatchLength, ModeId, Mutator } from "./modes.ts";
import type { MoveState, PlayerInput } from "./movement.ts";
import type { WeaponState } from "./weaponState.ts";
import { WEAPONS, type WeaponId } from "./weapons.ts";
import { GEAR, type GearId, type LethalId, type TacticalId } from "./gear.ts";
import { ZONE_NAMES } from "./hazards.ts";
import { STREAKS, type StreakId } from "./streaks.ts";
import type { ZoneState } from "./hotzone.ts";
import type { FlagState } from "./strongholds.ts";
import type { BeaconState } from "./relay.ts";
import type { DropState } from "./drops.ts";
import type { BreachState } from "./breach.ts";

/** What a kill or hit came from. */
export type KillSource = WeaponId | GearId | "barrel" | "fire" | "shock" | "mortar" | "sentry" | "charge";
export function sourceName(id: KillSource): string {
  if (id in WEAPONS) return WEAPONS[id as WeaponId].name;
  if (id in GEAR) return GEAR[id as GearId].name;
  if (id === "barrel") return "Explosive barrel";
  if (id === "mortar") return STREAKS.mortar.name;
  if (id === "sentry") return STREAKS.sentry.name;
  if (id === "charge") return "Breach charge";
  return ZONE_NAMES[id as "fire" | "shock"];
}

export type Phase = "lobby" | "countdown" | "playing" | "ended";

export interface LobbyPlayer {
  id: string;
  /** Small per-match number standing for the id in binary snapshots. */
  slot?: number;
  name: string;
  team: number;
  ready: boolean;
  bot: boolean;
  host: boolean;
  /** Calling card id (cosmetic). */
  card?: string;
}

export type TimeOfDay = "default" | "dusk" | "night" | "storm" | "snow";
export const TIMES_OF_DAY: TimeOfDay[] = ["default", "dusk", "night", "storm", "snow"];
/** Canned chat lines: quick to send mid-fight, and nothing to moderate. */
export const QUICK_CHAT = ["Enemy spotted!", "Need backup!", "On my way.", "Push with me!", "Fall back!", "Nice shot!", "Thanks!", "Good game!"] as const;

/** How sharp the bots are: reaction time, aim error, turn speed and sight range. */
export type BotSkill = "easy" | "normal" | "hard";
export const BOT_SKILLS: BotSkill[] = ["easy", "normal", "hard"];

export interface LobbyState {
  code: string;
  phase: Phase;
  mode: ModeId;
  map: MapId;
  players: LobbyPlayer[];
  /** Seconds left in countdown or end screen. */
  timer: number;
  /** Lighting for the match: the map's own look, dusk or night. */
  tod?: TimeOfDay;
  bots?: BotSkill;
  /** Low health, no regen, minimal HUD. */
  hardcore?: boolean;
  /** Match length; normal when missing. */
  length?: MatchLength;
  /** Lobby mutator; none when missing. */
  mutator?: Mutator;
  /** Shown in the match browser. */
  listed?: boolean;
  /** Seconds until a public lobby starts by itself. */
  autoStart?: number;
  /** Next-map vote, shown on the end screen. */
  vote?: { options: MapId[]; counts: number[] };
}

/** Compact per-player state sent in every snapshot. */
export interface NetPlayer {
  id: string;
  pos: Vec3;
  yaw: number;
  pitch: number;
  hp: number;
  alive: boolean;
  team: number;
  weapon: WeaponId;
  crouch: boolean;
  slide: boolean;
  ads: boolean;
  kills: number;
  deaths: number;
  score: number;
  /** Gun Game ladder level. */
  level: number;
  ping: number;
  /** Fired recently and not hidden by Ghostline: shows on enemy radar. */
  loud: boolean;
  /** Ghostline: footsteps make no sound. */
  quiet?: boolean;
  /** Riding a zipline. */
  zip?: boolean;
}

export type GameEvent =
  | { e: "shot"; by: string; from: Vec3; to: Vec3; weapon: WeaponId; src?: "sentry" }
  | { e: "hit"; by: string; target: string; zone: string; dmg: number; kill: boolean }
  | { e: "streak"; by: string; kind: StreakId }
  | { e: "mortar"; at: Vec3; in: number }
  | { e: "zone"; moved: boolean; team?: number }
  /** Strongholds: a point was captured by team, or knocked back to neutral (team -1). */
  | { e: "flag"; label: string; team: number }
  | { e: "beacon"; kind: "grab" | "drop" | "return" | "capture" | "reset"; team: number; by?: string }
  | { e: "pickup"; by: string; w: WeaponId }
  /** Breach: the charge was planted, defused or went off. */
  | { e: "charge"; kind: "planted" | "defused" | "blown"; by?: string; site: string; team: number }
  | { e: "kill"; killer: string; victim: string; weapon: KillSource; headshot: boolean; trick: boolean }
  | { e: "boom"; at: Vec3; size?: number }
  | { e: "throw"; by: string; gear: GearId }
  | { e: "stun"; at: Vec3 }
  | { e: "melee"; by: string }
  /** Elimination: a round ended (winner null = draw), or round n began. */
  | { e: "round"; winner?: number | null; start?: number }
  | { e: "core"; by: string; scored: boolean }
  | { e: "msg"; text: string }
  /** A teammate's ping: a spot, or an enemy they spotted. Only sent to that team. */
  | { e: "mark"; by: string; team: number; at: Vec3; enemy: boolean }
  /** A quick-chat line (index into QUICK_CHAT). Team-only in team modes. */
  | { e: "say"; by: string; team: number; line: number }
  /** A grapple hook bit at a point; the rope shows until the player arrives or lets go. */
  | { e: "hook"; by: string; at: Vec3 }
  /** A spray tag: the player's calling card emblem on a surface. */
  | { e: "spray"; by: string; at: Vec3; n: Vec3; card: string };

export interface SelfState {
  move: MoveState;
  weapon: WeaponState;
  respawnIn: number;
  protectedFor: number;
  /** Seconds of stun left. */
  stun: number;
  /** Seconds of Overdrive left. */
  overdrive?: number;
  lethal: GearCount;
  tactical: GearCount;
}

export interface GearCount { id: GearId; n: number }

/** Thrown gear, smoke and broken barrels, sent with every snapshot. */
export interface WorldState {
  gear: Array<{ id: number; g: GearId; p: [number, number, number]; armed: boolean; team: number; owner: string }>;
  smoke: Array<{ p: [number, number, number]; r: number; left: number }>;
  /** Prop indices of barrels that are currently blown up. */
  down: number[];
  /** Active Pulse Scans: whose radar shows every enemy, and for how long. */
  pulses: Array<{ team: number; owner: string; left: number }>;
  /** Harvest cores on the ground: team is the team of the player who dropped it. */
  cores?: Array<{ id: number; p: [number, number, number]; team: number }>;
  /** The Hotzone capture circle, in that mode only. */
  zone?: ZoneState;
  /** Strongholds points, in that mode only. */
  flags?: FlagState[];
  /** Relay beacons, in that mode only. */
  beacons?: BeaconState[];
  /** Guns lying on the floor, in loadout modes. */
  drops?: DropState[];
  /** Breach sites, the attacking team and the charge, in that mode only. */
  breach?: BreachState;
  /** Sentry turrets: where, which way they face, and seconds left. */
  sentries?: Array<{ id: number; p: [number, number, number]; yaw: number; team: number; owner: string; left: number }>;
}

export interface MatchResult {
  winnerTeam: number | null;
  winnerId: string | null;
  players: Array<{ id: string; name: string; team: number; kills: number; deaths: number; score: number }>;
}

/** Client -> server */
export type ClientMessage =
  | { t: "hello"; name: string; token?: string; card?: string }
  | { t: "inputs"; inputs: PlayerInput[] }
  | { t: "loadout"; primary: WeaponId; secondary: WeaponId; lethal?: LethalId; tactical?: TacticalId; perks?: string[]; att?: [string | null, string | null] }
  | { t: "team"; team: number }
  | { t: "ready"; ready: boolean }
  | { t: "config"; mode?: ModeId; map?: MapId; tod?: TimeOfDay; bots?: BotSkill; listed?: boolean; hardcore?: boolean; length?: MatchLength; mutator?: Mutator }
  | { t: "start" }
  | { t: "vote"; map: MapId }
  | { t: "addBot" }
  | { t: "removeBot" }
  | { t: "mark"; at: [number, number, number]; enemy: boolean }
  | { t: "say"; line: number }
  | { t: "spray" }
  /** Swap the gun in hand for the dropped gun at my feet. */
  | { t: "pickup" }
  /** Breach: start (on) or stop holding use to plant or defuse. */
  | { t: "act"; on: boolean }
  /** Parkour: go back to the start, or report a finished run (ms). */
  | { t: "restart" }
  | { t: "trial"; ms: number }
  | { t: "ping"; c: number; rtt?: number };

/** Server -> client */
export type ServerMessage =
  | { t: "welcome"; id: string; tick: number; lobby: LobbyState }
  | { t: "lobby"; lobby: LobbyState }
  | { t: "start"; tick: number; mode: ModeId; map: MapId }
  | {
      t: "snap";
      tick: number;
      /** Last input seq processed for the receiving player. */
      ack: number;
      self: SelfState | null;
      players: NetPlayer[];
      events: GameEvent[];
      teamScore: [number, number];
      timeLeft: number;
      world: WorldState;
    }
  | { t: "end"; result: MatchResult }
  | { t: "pong"; c: number }
  | { t: "error"; message: string };
