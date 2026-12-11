import type { MapId } from "./map.ts";
import type { Vec3 } from "./math.ts";
import type { ModeId } from "./modes.ts";
import type { MoveState, PlayerInput } from "./movement.ts";
import type { WeaponState } from "./weaponState.ts";
import type { WeaponId } from "./weapons.ts";

export type Phase = "lobby" | "countdown" | "playing" | "ended";

export interface LobbyPlayer {
  id: string;
  name: string;
  team: number;
  ready: boolean;
  bot: boolean;
  host: boolean;
}

export interface LobbyState {
  code: string;
  phase: Phase;
  mode: ModeId;
  map: MapId;
  players: LobbyPlayer[];
  /** Seconds left in countdown or end screen. */
  timer: number;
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
}

export type GameEvent =
  | { e: "shot"; by: string; from: Vec3; to: Vec3; weapon: WeaponId }
  | { e: "hit"; by: string; target: string; zone: string; dmg: number; kill: boolean }
  | { e: "kill"; killer: string; victim: string; weapon: WeaponId; headshot: boolean; trick: boolean }
  | { e: "boom"; at: Vec3 }
  | { e: "melee"; by: string }
  | { e: "msg"; text: string };

export interface SelfState {
  move: MoveState;
  weapon: WeaponState;
  respawnIn: number;
  protectedFor: number;
}

export interface MatchResult {
  winnerTeam: number | null;
  winnerId: string | null;
  players: Array<{ id: string; name: string; team: number; kills: number; deaths: number; score: number }>;
}

/** Client -> server */
export type ClientMessage =
  | { t: "hello"; name: string; token?: string }
  | { t: "inputs"; inputs: PlayerInput[] }
  | { t: "loadout"; primary: WeaponId; secondary: WeaponId }
  | { t: "team"; team: number }
  | { t: "ready"; ready: boolean }
  | { t: "config"; mode?: ModeId; map?: MapId }
  | { t: "start" }
  | { t: "addBot" }
  | { t: "removeBot" }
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
    }
  | { t: "end"; result: MatchResult }
  | { t: "pong"; c: number }
  | { t: "error"; message: string };
