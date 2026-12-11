import { MOVE } from "./tuning.ts";

export interface Vec3 { x: number; y: number; z: number }

export interface MoveInput {
  /** -1..1 strafe (x) and forward (z), already rotated into world space */
  wishX: number;
  wishZ: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
}

export interface MoveState {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
}

export function jumpVelocity(): number {
  return Math.sqrt(2 * MOVE.gravity * MOVE.jumpHeight);
}

/**
 * One deterministic movement step. Runs identically on client (prediction)
 * and server (authority). Floor is y = 0 until real collision lands.
 */
export function stepMovement(s: MoveState, input: MoveInput, dt: number): MoveState {
  const vel = { ...s.vel };
  let grounded = s.grounded;

  const len = Math.hypot(input.wishX, input.wishZ);
  const dirX = len > 0 ? input.wishX / len : 0;
  const dirZ = len > 0 ? input.wishZ / len : 0;
  const maxSpeed = input.crouch ? MOVE.crouchSpeed : input.sprint ? MOVE.sprintSpeed : MOVE.walkSpeed;

  if (grounded) {
    const speed = Math.hypot(vel.x, vel.z);
    if (speed > 0) {
      const drop = speed * MOVE.groundFriction * dt;
      const scale = Math.max(speed - drop, 0) / speed;
      vel.x *= scale;
      vel.z *= scale;
    }
  }

  const accel = grounded ? MOVE.groundAccel : MOVE.airAccel;
  const current = vel.x * dirX + vel.z * dirZ;
  const add = Math.min(Math.max(maxSpeed - current, 0), accel * maxSpeed * dt);
  vel.x += dirX * add;
  vel.z += dirZ * add;

  if (grounded && input.jump) {
    vel.y = jumpVelocity();
    grounded = false;
  }
  if (!grounded) vel.y -= MOVE.gravity * dt;

  const pos = { x: s.pos.x + vel.x * dt, y: s.pos.y + vel.y * dt, z: s.pos.z + vel.z * dt };
  if (pos.y <= 0) {
    pos.y = 0;
    vel.y = 0;
    grounded = true;
  }
  return { pos, vel, grounded };
}
