/** Server simulation rate. Client and server both step movement at this rate. */
export const TICK_RATE = 60;
export const TICK_SECONDS = 1 / TICK_RATE;

/** Movement tuning, meters per second. Starting values from the design doc. */
export const MOVE = {
  walkSpeed: 5.0,
  sprintSpeed: 7.0,
  crouchSpeed: 3.0,
  groundAccel: 60,
  groundFriction: 8,
  airAccel: 12,
  gravity: 22,
  jumpHeight: 1.1,
} as const;

export const MAX_PLAYERS = 6;
