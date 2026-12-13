/** Server simulation rate. Client and server both step movement at this rate. */
export const TICK_RATE = 60;
export const TICK_SECONDS = 1 / TICK_RATE;
/** Snapshots per second sent by the server. */
export const SNAPSHOT_RATE = 20;
export const SNAPSHOT_EVERY = TICK_RATE / SNAPSHOT_RATE;

/** Movement tuning (meters, seconds). Values from the design doc. */
export const MOVE = {
  walkSpeed: 5.0,
  sprintSpeed: 7.0,
  tacSprintSpeed: 8.2,
  tacSprintTime: 2.5,
  tacSprintCooldown: 6,
  crouchSpeed: 3.0,
  adsSpeedMult: 0.6,
  groundAccel: 10,
  groundFriction: 8,
  airAccel: 2.5,
  gravity: 22,
  jumpHeight: 1.1,
  slideBoostSpeed: 9.5,
  slideMinSpeed: 5.5,
  slideTime: 0.8,
  slideFriction: 1.2,
  slideEndSpeed: 3.2,
  slideBoostCooldown: 1.5,
  slideHopKeep: 0.9,
  mantleMaxHeight: 2.4,
  /** Sprinting into cover up to this tall and this deep vaults over it. */
  vaultMaxHeight: 1.15,
  vaultMaxDepth: 1.6,
  mantleMinHeight: 0.45,
  mantleTime: 0.4,
  wallBounceUp: 0.8,
  wallBouncePush: 6,
  doubleTapWindow: 0.3,
} as const;

/** Ziplines: riding speed, how far below the cable your feet hang, and how close your hands must pass to grab it. */
export const ZIP = { speed: 13, hang: 1.95, reach: 0.85, cooldown: 0.6 } as const;
/** Grapple hook (tactical): reach, pull strength, top speed, how long it holds, and how close lets go. */
export const GRAPPLE = { range: 26, pull: 60, maxSpeed: 19, maxTime: 1.6, release: 1.8 } as const;

export const PLAYER = {
  radius: 0.35,
  height: 1.8,
  crouchHeight: 1.2,
  eyeHeight: 1.62,
  crouchEyeHeight: 1.05,
  maxHealth: 150,
  regenDelay: 4,
  regenPerSecond: 60,
  respawnTime: 3,
  /** Seconds of invulnerability after spawning, broken by firing. */
  spawnProtection: 2.5,
} as const;

export const MAX_PLAYERS = 6;
/** Seconds of lag compensation the server will rewind. */
export const MAX_REWIND = 0.25;

/** Hardcore: little health, no regeneration, minimal HUD. */
export const HARDCORE = { maxHealth: 60 } as const;
/** Full health for a player in this match. */
export function maxHealthFor(hardcore: boolean | undefined): number {
  return hardcore ? HARDCORE.maxHealth : PLAYER.maxHealth;
}
