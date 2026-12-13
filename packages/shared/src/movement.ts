import { GRAPPLE, MOVE, PLAYER, ZIP } from "./tuning.ts";
import { clamp, forwardXZ, lerp, lookDir, type Vec3 } from "./math.ts";
import type { Box, Pad, Zip } from "./map.ts";
import { collidesAny, moveAndCollide, onGround, playerAabb, rayWorld } from "./physics.ts";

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
  /** Seconds the current mantle or vault takes. */
  mantleDur: number;
  /** Highest point of a vault arc, or NO_VAULT for a climb. */
  vaultPeak: number;
  wallBounced: boolean;
  /** Seconds since the last movement trick (slide, air, mantle) for Slipstream scoring. */
  trick: number;
  jumpHeld: boolean;
  sprintHeld: boolean;
  crouchHeld: boolean;
  /** Zipline being ridden (index into the map's zips), or -1. */
  zip: number;
  /** Position along the cable 0..1, and which way we ride (+1 toward b). */
  zipT: number;
  zipDir: number;
  /** Seconds before another zipline can be grabbed. */
  zipCd: number;
  /** In a launch pad's arc: no air control, so everyone lands where the pad aims. */
  padFlight?: boolean;
  /** Grapple hook anchor while reeling in, and seconds on the line. */
  hook?: Vec3 | null;
  hookT?: number;
}

const NO_VAULT = -1e6;

export function newMoveState(pos: Vec3): MoveState {
  return {
    pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, grounded: true, crouched: false,
    slide: 0, slideCd: 0, tac: 0, tacCd: 0, sprintTap: 99, sprinting: false,
    mantle: -1, mantleFrom: { ...pos }, mantleTo: { ...pos }, mantleDur: MOVE.mantleTime, vaultPeak: NO_VAULT, wallBounced: false, trick: 99,
    jumpHeld: false, sprintHeld: false, crouchHeld: false,
    zip: -1, zipT: 0, zipDir: 1, zipCd: 0,
  };
}

export function cloneMove(s: MoveState): MoveState {
  return { ...s, pos: { ...s.pos }, vel: { ...s.vel }, mantleFrom: { ...s.mantleFrom }, mantleTo: { ...s.mantleTo }, hook: s.hook ? { ...s.hook } : null };
}

/** Grab the nearest cable within reach of our hands; ride the way we are looking. */
function grabZip(s: MoveState, f: { x: number; z: number }, zips: readonly Zip[]): boolean {
  const hx = s.pos.x, hy = s.pos.y + ZIP.hang, hz = s.pos.z;
  for (let i = 0; i < zips.length; i++) {
    const { a, b } = zips[i]!;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    const t = clamp(((hx - a.x) * dx + (hy - a.y) * dy + (hz - a.z) * dz) / len2, 0, 1);
    const px = a.x + dx * t, py = a.y + dy * t, pz = a.z + dz * t;
    if ((hx - px) ** 2 + (hy - py) ** 2 + (hz - pz) ** 2 > ZIP.reach * ZIP.reach) continue;
    // Look decides the direction; at an end there is only one way to go.
    let dir = f.x * dx + f.z * dz >= 0 ? 1 : -1;
    if (t > 0.97) dir = -1;
    if (t < 0.03) dir = 1;
    s.zip = i; s.zipT = t; s.zipDir = dir;
    s.slide = 0; s.mantle = -1; s.trick = 0; s.wallBounced = false;
    return true;
  }
  return false;
}

/** Slide along the cable; jump or crouch lets go, the end of the line throws you off with your speed. */
function rideZip(s: MoveState, z: Zip, dt: number, jump: boolean, crouch: boolean) {
  const dx = z.b.x - z.a.x, dy = z.b.y - z.a.y, dz = z.b.z - z.a.z;
  const len = Math.hypot(dx, dy, dz);
  s.zipT += (s.zipDir * ZIP.speed * dt) / len;
  const end = s.zipT <= 0 || s.zipT >= 1;
  const t = clamp(s.zipT, 0, 1);
  s.pos = { x: z.a.x + dx * t, y: z.a.y + dy * t - ZIP.hang, z: z.a.z + dz * t };
  const k = (s.zipDir * ZIP.speed) / len;
  s.vel = { x: dx * k, y: dy * k, z: dz * k };
  s.grounded = false; s.sprinting = false; s.slide = 0; s.trick = 0;
  if (end || jump || crouch) {
    s.zip = -1;
    s.zipCd = ZIP.cooldown;
    s.vel.x *= 0.75; s.vel.z *= 0.75;
    s.vel.y = jump ? jumpVelocity() * 0.8 : Math.max(0, s.vel.y);
  }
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
  /** Launch pads on the map. */
  pads?: readonly Pad[];
  /** Ziplines on the map. */
  zips?: readonly Zip[];
  /** A grapple hook may fire this step if input.tactical is pressed. */
  grapple?: boolean;
  /** Gravity multiplier from a lobby mutator (pad arcs ignore it). */
  gravityMult?: number;
}

/** Where a grapple fired now would bite: a surface within range, above our feet. */
export function grappleTarget(s: MoveState, yaw: number, pitch: number, boxes: readonly Box[]): Vec3 | null {
  const eye = { x: s.pos.x, y: s.pos.y + eyeHeight(s), z: s.pos.z };
  const d = lookDir(yaw, pitch);
  const t = rayWorld(eye, d, boxes, GRAPPLE.range);
  if (t >= GRAPPLE.range) return null;
  const at = { x: eye.x + d.x * t, y: eye.y + d.y * t, z: eye.z + d.z * t };
  return at.y > s.pos.y + 1 ? at : null;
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
  s.mantleDur = MOVE.mantleTime * (0.7 + 0.25 * Math.max(0, best - s.pos.y));
  s.vaultPeak = NO_VAULT;
  s.vel = { x: 0, y: 0, z: 0 };
  s.slide = 0;
  s.tac = 0;
  return true;
}

/**
 * Vault: sprinting into low, thin cover carries you over it without losing speed.
 * Returns false (and changes nothing) when the obstacle is too tall, too deep or
 * the landing is blocked.
 */
function tryVault(s: MoveState, fx: number, fz: number, boxes: readonly Box[]): boolean {
  const r = PLAYER.radius;
  const reach = r + 0.35;
  const px = s.pos.x + fx * reach, pz = s.pos.z + fz * reach;
  let top: number | null = null;
  for (const b of boxes) {
    if (px < b.min.x || px > b.max.x || pz < b.min.z || pz > b.max.z) continue;
    const rise = b.max.y - s.pos.y;
    if (rise <= 0.05) continue;
    if (rise < MOVE.mantleMinHeight || rise > MOVE.vaultMaxHeight) return false;
    top = Math.max(top ?? -Infinity, b.max.y);
  }
  if (top === null) return false;
  // Walk forward until the ground is clear of anything above knee height.
  const blocked = (x: number, z: number) => boxes.some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && b.max.y > s.pos.y + 0.3 && b.min.y < s.pos.y + PLAYER.height);
  let d = reach;
  while (d < reach + MOVE.vaultMaxDepth && blocked(s.pos.x + fx * d, s.pos.z + fz * d)) d += 0.1;
  if (d >= reach + MOVE.vaultMaxDepth) return false;
  const land = { x: s.pos.x + fx * (d + r + 0.1), y: s.pos.y, z: s.pos.z + fz * (d + r + 0.1) };
  if (collidesAny(playerAabb(land, r, PLAYER.height), boxes)) return false;
  // The arc over the top needs head room.
  const mid = { x: (s.pos.x + land.x) / 2, y: top + 0.05, z: (s.pos.z + land.z) / 2 };
  if (collidesAny(playerAabb(mid, r * 0.8, PLAYER.crouchHeight), boxes)) return false;
  const speed = Math.max(Math.hypot(s.vel.x, s.vel.z), MOVE.sprintSpeed);
  s.mantle = 0;
  s.mantleFrom = { ...s.pos };
  s.mantleTo = land;
  s.vaultPeak = top + 0.1;
  s.mantleDur = clamp(Math.hypot(land.x - s.pos.x, land.z - s.pos.z) / (speed * 0.9), 0.22, 0.5);
  s.vel = { x: fx * speed, y: 0, z: fz * speed };
  s.slide = 0;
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
  s.zipCd = Math.max(0, (s.zipCd ?? 0) - dt);
  if (s.zip === undefined) s.zip = -1;

  if (!ctx.canMove) {
    s.vel = { x: 0, y: 0, z: 0 };
    s.slide = 0; s.tac = 0; s.mantle = -1; s.sprinting = false; s.zip = -1;
    return s;
  }

  // --- Mantle in progress: scripted climb, no other control.
  if (s.mantle >= 0) {
    s.mantle += dt / s.mantleDur;
    const t = Math.min(s.mantle, 1);
    if (s.vaultPeak > NO_VAULT) {
      // Vault: one smooth arc, momentum kept for the landing.
      const lift = Math.min(1, Math.sin(Math.PI * t) * 1.6);
      s.pos = {
        x: lerp(s.mantleFrom.x, s.mantleTo.x, t),
        y: lerp(s.mantleFrom.y, s.mantleTo.y, t) + (s.vaultPeak - s.mantleFrom.y) * lift,
        z: lerp(s.mantleFrom.z, s.mantleTo.z, t),
      };
      if (s.mantle >= 1) { s.mantle = -1; s.vaultPeak = NO_VAULT; s.grounded = true; s.trick = 0; s.pos.y = s.mantleTo.y; }
      return s;
    }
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

  // --- Zipline: ride it, or grab one we jumped into.
  if (s.zip >= 0 && ctx.zips?.[s.zip]) {
    rideZip(s, ctx.zips[s.zip]!, dt, jumpPressed, crouchPressed);
    return s;
  }
  s.zip = -1;
  if (!s.grounded && s.zipCd <= 0 && ctx.zips?.length && grabZip(s, f, ctx.zips)) { s.hook = null; return s; }

  // --- Grapple: fire on the press, then reel toward the anchor. Jump lets go with a hop.
  if (ctx.grapple && input.tactical && !s.hook) {
    const at = grappleTarget(s, input.yaw, input.pitch, ctx.boxes);
    if (at) { s.hook = at; s.hookT = 0; s.slide = 0; s.padFlight = false; s.trick = 0; s.wallBounced = false; }
  }
  let hookJumped = false;
  if (s.hook) {
    s.hookT = (s.hookT ?? 0) + dt;
    const dx = s.hook.x - s.pos.x, dy = s.hook.y - (s.pos.y + 1), dz = s.hook.z - s.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < GRAPPLE.release || s.hookT > GRAPPLE.maxTime || jumpPressed) {
      s.hook = null;
      if (jumpPressed) { s.vel.y = Math.max(s.vel.y, jumpVelocity() * 0.8); hookJumped = true; }
    } else {
      s.vel.x += (dx / dist) * GRAPPLE.pull * dt;
      s.vel.y += (dy / dist) * GRAPPLE.pull * dt + MOVE.gravity * (ctx.gravityMult ?? 1) * dt * 0.5;
      s.vel.z += (dz / dist) * GRAPPLE.pull * dt;
      const sp = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
      if (sp > GRAPPLE.maxSpeed) { const k = GRAPPLE.maxSpeed / sp; s.vel.x *= k; s.vel.y *= k; s.vel.z *= k; }
      s.grounded = false;
      s.trick = 0;
    }
  }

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
  if (input.forward > 0.5 && s.grounded && (s.sprinting || jumpPressed || s.slide > 0) && Math.hypot(s.vel.x, s.vel.z) > MOVE.walkSpeed * 0.8) {
    if (tryVault(s, f.x, f.z, ctx.boxes)) return s;
  }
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
  if (s.grounded || s.zip >= 0) s.padFlight = false;
  if (hasWish && s.slide <= 0 && !s.padFlight) {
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

  // --- Launch pads: standing on one throws you along its arc.
  if (s.grounded && ctx.pads) {
    for (const p of ctx.pads) {
      if (Math.abs(s.pos.y - p.at.y) > 0.3) continue;
      const dx = s.pos.x - p.at.x, dz = s.pos.z - p.at.z;
      if (dx * dx + dz * dz > p.r * p.r) continue;
      s.vel = { ...p.boost };
      s.grounded = false;
      s.padFlight = true;
      s.slide = 0;
      s.trick = 0;
      s.wallBounced = false;
      break;
    }
  }

  // --- Jump, slide-hop, wall-bounce.
  if (jumpPressed && !hookJumped) {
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
        s.padFlight = false;
      }
    }
  }

  if (!s.grounded) s.vel.y -= MOVE.gravity * (s.padFlight ? 1 : ctx.gravityMult ?? 1) * dt;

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
