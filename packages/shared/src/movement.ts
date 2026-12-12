import { MOVE, PLAYER } from "./tuning.ts";
import { clamp, forwardXZ, lerp, type Vec3 } from "./math.ts";
import type { Box } from "./map.ts";
import { collidesAny, moveAndCollide, onGround, playerAabb } from "./physics.ts";

export type { Vec3 } from "./math.ts";

/** One tick of player input. Sent to the server for every client tick. */
export interface PlayerInput {
  seq: number;
  /** -1..1 */
  forward: number;
  /** -1..1 */
  right: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  sprint: boolean;
  crouch: boolean;
  fire: boolean;
  ads: boolean;
  reload: boolean;
  melee: boolean;
  /** Throw or place lethal gear (G) / tactical gear (Q). Edge-triggered on the server. */
  lethal: boolean;
  tactical: boolean;
  /** Weapon slot requested: 0 primary, 1 secondary. */
  slot: number;
  /** Server tick the client was looking at when this input was made (for lag compensation). */
  viewTick: number;
}

export const emptyInput = (seq = 0): PlayerInput => ({
  seq, forward: 0, right: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false,
  fire: false, ads: false, reload: false, melee: false, lethal: false, tactical: false, slot: 0, viewTick: 0,
});

export interface MoveState {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
  crouched: boolean;
  /** Seconds of slide remaining (0 when not sliding). */
  slide: number;
  slideCd: number;
  /** Seconds of tactical sprint remaining. */
  tac: number;
  tacCd: number;
  /** Seconds since sprint was last pressed, for double tap. */
  sprintTap: number;
  sprinting: boolean;
  /** Mantle progress 0..1, or -1 when not mantling. */
  mantle: number;
  mantleFrom: Vec3;
  mantleTo: Vec3;
  wallBounced: boolean;
  /** Seconds since the last movement trick (slide, air, mantle) for Slipstream scoring. */
  trick: number;
  jumpHeld: boolean;
  sprintHeld: boolean;
  crouchHeld: boolean;
}

export function newMoveState(pos: Vec3): MoveState {
  return {
    pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, grounded: true, crouched: false,
    slide: 0, slideCd: 0, tac: 0, tacCd: 0, sprintTap: 99, sprinting: false,
    mantle: -1, mantleFrom: { ...pos }, mantleTo: { ...pos }, wallBounced: false, trick: 99,
    jumpHeld: false, sprintHeld: false, crouchHeld: false,
  };
}

export function cloneMove(s: MoveState): MoveState {
  return { ...s, pos: { ...s.pos }, vel: { ...s.vel }, mantleFrom: { ...s.mantleFrom }, mantleTo: { ...s.mantleTo } };
}

export const jumpVelocity = () => Math.sqrt(2 * MOVE.gravity * MOVE.jumpHeight);
export const playerHeight = (s: MoveState) => (s.crouched || s.slide > 0 ? PLAYER.crouchHeight : PLAYER.height);
export const eyeHeight = (s: MoveState) => (s.crouched || s.slide > 0 ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight);
/** True while doing something Slipstream rewards. */
export const isTricking = (s: MoveState) => s.slide > 0 || !s.grounded || s.mantle >= 0 || s.trick < 1;

export interface MoveContext {
  boxes: readonly Box[];
  /** Weapon move-speed multiplier. */
  speedMult: number;
  /** True when aiming down sights. */
  ads: boolean;
  /** False while dead or frozen. */
  canMove: boolean;
}

function tryMantle(s: MoveState, fx: number, fz: number, boxes: readonly Box[]): boolean {
  const r = PLAYER.radius;
  const reach = r + 0.45;
  const px = s.pos.x + fx * reach;
  const pz = s.pos.z + fz * reach;
  let best: number | null = null;
  for (const b of boxes) {
    if (px < b.min.x || px > b.max.x || pz < b.min.z || pz > b.max.z) continue;
    const rise = b.max.y - s.pos.y;
    if (rise < MOVE.mantleMinHeight || rise > MOVE.mantleMaxHeight) continue;
    if (best === null || b.max.y > best) best = b.max.y;
  }
  if (best === null) return false;
  const to = { x: s.pos.x + fx * (reach + 0.1), y: best + 0.001, z: s.pos.z + fz * (reach + 0.1) };
  if (collidesAny(playerAabb(to, r, PLAYER.crouchHeight), boxes)) return false;
  // Path straight up must be clear too.
  const up = { x: s.pos.x, y: best + 0.001, z: s.pos.z };
  if (collidesAny(playerAabb(up, r * 0.9, PLAYER.crouchHeight), boxes)) return false;
  s.mantle = 0;
  s.mantleFrom = { ...s.pos };
  s.mantleTo = to;
  s.vel = { x: 0, y: 0, z: 0 };
  s.slide = 0;
  s.tac = 0;
  return true;
}

function wallNormal(s: MoveState, boxes: readonly Box[]): { x: number; z: number } | null {
  const h = playerHeight(s);
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const probe = { x: s.pos.x - nx * 0.25, y: s.pos.y + 0.2, z: s.pos.z - nz * 0.25 };
    if (collidesAny(playerAabb(probe, PLAYER.radius, h - 0.4), boxes)) return { x: nx, z: nz };
  }
  return null;
}

/**
 * One deterministic movement step. Runs identically on the client (prediction)
 * and the server (authority).
 */
export function stepMovement(prev: MoveState, input: PlayerInput, dt: number, ctx: MoveContext): MoveState {
  const s = cloneMove(prev);
  const jumpPressed = input.jump && !s.jumpHeld;
  const sprintPressed = input.sprint && !s.sprintHeld;
  const crouchPressed = input.crouch && !s.crouchHeld;
  s.jumpHeld = input.jump;
  s.sprintHeld = input.sprint;
  s.crouchHeld = input.crouch;
  s.slideCd = Math.max(0, s.slideCd - dt);
  s.tacCd = Math.max(0, s.tacCd - dt);
  s.sprintTap += dt;
  s.trick += dt;

  if (!ctx.canMove) {
    s.vel = { x: 0, y: 0, z: 0 };
    s.slide = 0; s.tac = 0; s.mantle = -1; s.sprinting = false;
    return s;
  }

  // --- Mantle in progress: scripted climb, no other control.
  if (s.mantle >= 0) {
    s.mantle += dt / MOVE.mantleTime;
    const t = Math.min(s.mantle, 1);
    const up = Math.min(t / 0.6, 1);
    const fwd = clamp((t - 0.4) / 0.6, 0, 1);
    s.pos = {
      x: lerp(s.mantleFrom.x, s.mantleTo.x, fwd),
      y: lerp(s.mantleFrom.y, s.mantleTo.y, up),
      z: lerp(s.mantleFrom.z, s.mantleTo.z, fwd),
    };
    if (s.mantle >= 1) {
      s.mantle = -1;
      s.grounded = true;
      s.crouched = collidesAny(playerAabb(s.pos, PLAYER.radius, PLAYER.height), ctx.boxes);
      s.trick = 0;
    }
    return s;
  }

  const f = forwardXZ(input.yaw);
  const rx = -f.z, rz = f.x; // right vector
  let wishX = f.x * input.forward + rx * input.right;
  let wishZ = f.z * input.forward + rz * input.right;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1) { wishX /= wishLen; wishZ /= wishLen; }
  const hasWish = wishLen > 0.01;

  // --- Sprint and tactical sprint.
  if (sprintPressed) {
    if (s.sprintTap < MOVE.doubleTapWindow && s.tacCd <= 0 && s.grounded) {
      s.tac = MOVE.tacSprintTime;
      s.tacCd = MOVE.tacSprintCooldown;
    }
    s.sprintTap = 0;
  }
  const canSprint = input.forward > 0.5 && !ctx.ads && !s.crouched && s.slide <= 0;
  s.sprinting = (input.sprint || s.tac > 0) && canSprint;
  if (!s.sprinting) s.tac = 0;
  if (s.tac > 0) s.tac = Math.max(0, s.tac - dt);

  // --- Crouch / slide.
  const hSpeed = Math.hypot(s.vel.x, s.vel.z);
  if (crouchPressed && s.grounded && s.slide <= 0 && (s.sprinting || hSpeed > MOVE.slideMinSpeed) && hSpeed > MOVE.slideMinSpeed - 0.5) {
    s.slide = MOVE.slideTime;
    s.sprinting = false;
    s.tac = 0;
    s.trick = 0;
    if (s.slideCd <= 0 && hSpeed > 0.01) {
      const boost = Math.max(hSpeed, MOVE.slideBoostSpeed);
      s.vel.x = (s.vel.x / hSpeed) * boost;
      s.vel.z = (s.vel.z / hSpeed) * boost;
      s.slideCd = MOVE.slideBoostCooldown;
    }
  }
  if (s.slide > 0) {
    s.slide -= dt;
    if (s.slide <= 0 || hSpeed < MOVE.slideEndSpeed || !input.crouch && s.slide < MOVE.slideTime - 0.25) {
      s.slide = 0;
    }
    s.trick = 0;
  }
  const wantCrouch = input.crouch || s.slide > 0;
  if (wantCrouch) s.crouched = true;
  else if (s.crouched && !collidesAny(playerAabb(s.pos, PLAYER.radius, PLAYER.height), ctx.boxes)) s.crouched = false;

  // --- Target speed.
  let maxSpeed = s.crouched ? MOVE.crouchSpeed : s.tac > 0 ? MOVE.tacSprintSpeed : s.sprinting ? MOVE.sprintSpeed : MOVE.walkSpeed;
  if (ctx.ads) maxSpeed *= MOVE.adsSpeedMult;
  maxSpeed *= ctx.speedMult;

  // --- Mantle: pressing forward into a ledge (from ground with jump, or any time in the air).
  if (input.forward > 0.5 && (jumpPressed || !s.grounded) && s.slide <= 0) {
    if (tryMantle(s, f.x, f.z, ctx.boxes)) return s;
  }

  // --- Friction and acceleration.
  if (s.grounded) {
    const fr = s.slide > 0 ? MOVE.slideFriction : MOVE.groundFriction;
    const speed = Math.hypot(s.vel.x, s.vel.z);
    if (speed > 0) {
      const control = s.slide > 0 ? speed : Math.max(speed, 1);
      const drop = control * fr * dt;
      const scale = Math.max(speed - drop, 0) / speed;
      s.vel.x *= scale;
      s.vel.z *= scale;
    }
  }
  if (hasWish && s.slide <= 0) {
    const accel = s.grounded ? MOVE.groundAccel : MOVE.airAccel;
    const current = s.vel.x * wishX + s.vel.z * wishZ;
    const add = Math.min(Math.max(maxSpeed * Math.min(wishLen, 1) - current, 0), accel * maxSpeed * dt);
    s.vel.x += wishX * add;
    s.vel.z += wishZ * add;
  } else if (hasWish && s.slide > 0) {
    // Light steering while sliding.
    const speed = Math.hypot(s.vel.x, s.vel.z);
    s.vel.x += wishX * 4 * dt;
    s.vel.z += wishZ * 4 * dt;
    const ns = Math.hypot(s.vel.x, s.vel.z);
    if (ns > 0) { s.vel.x *= speed / ns; s.vel.z *= speed / ns; }
  }

  // --- Jump, slide-hop, wall-bounce.
  if (jumpPressed) {
    if (s.grounded) {
      if (s.slide > 0) {
        s.vel.x *= MOVE.slideHopKeep;
        s.vel.z *= MOVE.slideHopKeep;
        s.slide = 0;
        s.trick = 0;
      }
      s.vel.y = jumpVelocity();
      s.grounded = false;
    } else if (!s.wallBounced) {
      const n = wallNormal(s, ctx.boxes);
      if (n) {
        s.vel.y = jumpVelocity() * MOVE.wallBounceUp;
        const into = s.vel.x * n.x + s.vel.z * n.z;
        if (into < 0) { s.vel.x -= into * n.x; s.vel.z -= into * n.z; }
        s.vel.x += n.x * MOVE.wallBouncePush;
        s.vel.z += n.z * MOVE.wallBouncePush;
        s.wallBounced = true;
        s.trick = 0;
      }
    }
  }

  if (!s.grounded) s.vel.y -= MOVE.gravity * dt;

  const h = playerHeight(s);
  const res = moveAndCollide(s.pos, s.vel.x * dt, s.vel.y * dt, s.vel.z * dt, PLAYER.radius, h, ctx.boxes);
  s.pos = res.pos;
  if (res.hitX) s.vel.x = 0;
  if (res.hitZ) s.vel.z = 0;
  if (res.hitCeil && s.vel.y > 0) s.vel.y = 0;
  const wasGrounded = s.grounded;
  s.grounded = (res.hitFloor && s.vel.y <= 0) || (s.vel.y <= 0 && onGround(s.pos, PLAYER.radius, ctx.boxes));
  if (s.grounded) {
    s.vel.y = 0;
    s.wallBounced = false;
  }
  if (!s.grounded && wasGrounded && s.vel.y <= 0) {
    // Walked off a ledge.
    s.trick = 0;
  }
  if (!s.grounded) s.trick = 0;
  return s;
}
