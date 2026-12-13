import type { Attachments } from "@sps/shared";
import {
  PLAYER, emptyInput, newMoveState, newWeaponState,
  DEFAULT_PERKS, perkMods, type LethalId, type PerkId, type PerkMods, type MoveState, type PlayerInput, type TacticalId, type WeaponId, type WeaponState,
} from "@sps/shared";
import type { BotBrain } from "./bots.ts";

export interface Player {
  id: string;
  /** Stands for the id in binary snapshots. */
  slot: number;
  /** Attachments on primary and secondary. */
  att: Attachments;
  name: string;
  /** Kills since the last death, for scorestreaks. */
  streak: number;
  card: string;
  team: number;
  ready: boolean;
  bot: BotBrain | null;
  ws: WebSocket | null;
  userId: string | null;
  move: MoveState;
  weapon: WeaponState;
  loadout: [WeaponId, WeaponId];
  lethal: LethalId;
  perks: PerkId[];
  mods: PerkMods;
  tactical: TacticalId;
  lethalN: number;
  tacticalN: number;
  stunUntil: number;
  overdriveUntil?: number;
  lastShotAt: number;
  /** When this player last pinged, to rate-limit marks. */
  lastMarkAt: number;
  lastSayAt: number;
  lastSprayAt: number;
  /** Breach: holding use, and for how long. */
  acting?: boolean;
  actT?: number;
  lastTrialAt: number;
  /** Last time this person touched the controls. */
  activeAt?: number;
  lastLook?: number;
  /** Team picked in the lobby, restored after modes that reshuffle teams. */
  lobbyTeam?: number;
  prevLethal: boolean;
  prevTactical: boolean;
  inputs: PlayerInput[];
  lastInput: PlayerInput;
  ack: number;
  hp: number;
  alive: boolean;
  respawnAt: number;
  lastDamageAt: number;
  protectedUntil: number;
  kills: number;
  deaths: number;
  score: number;
  level: number;
  ping: number;
  joinedAt: number;
}

const BOT_CARDS = ["rookie"];

export function newPlayer(id: string, name: string, team: number, ws: WebSocket | null, bot: BotBrain | null, now: number): Player {
  const loadout: [WeaponId, WeaponId] = ["vanta", "hammer"];
  return {
    id, slot: 0, att: [null, null], name, streak: 0, card: bot ? BOT_CARDS[id.length % BOT_CARDS.length]! : "dawn", team, ready: !!bot, bot, ws, userId: null,
    move: newMoveState({ x: 0, y: 0, z: 0 }), weapon: newWeaponState(loadout), loadout,
    perks: [...DEFAULT_PERKS], mods: perkMods(DEFAULT_PERKS), lethal: "shard", tactical: "fog", lethalN: 0, tacticalN: 0, stunUntil: 0, lastShotAt: -99, lastMarkAt: -99, lastSayAt: -99, lastSprayAt: -99, lastTrialAt: -99, prevLethal: false, prevTactical: false,
    inputs: [], lastInput: emptyInput(0), ack: 0,
    hp: PLAYER.maxHealth, alive: false, respawnAt: 0, lastDamageAt: 0, protectedUntil: 0,
    kills: 0, deaths: 0, score: 0, level: 0, ping: 0, joinedAt: now,
  };
}
