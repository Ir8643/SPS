/** Controller support through the standard Gamepad API layout (Xbox / PlayStation / most others). */
export const PAD = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
} as const;

export interface PadState {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  held: (b: number) => boolean;
  pressed: (b: number) => boolean;
  /** Any stick or button in use this frame. */
  active: boolean;
}

const DEAD = 0.15;
/** Radial dead zone, then rescale so the stick still reaches 1. */
function stick(x: number, y: number): [number, number] {
  const m = Math.hypot(x, y);
  if (m < DEAD) return [0, 0];
  const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
  return [x * k, y * k];
}

export class Gamepads {
  private prev: boolean[] = [];
  private pad: Gamepad | null = null;
  private busyUntil = 0;
  /** Rumble strength multiplier; 0 turns it off. */
  strength = 1;

  /**
   * Shake the connected pad (where the browser supports it). A stronger effect
   * replaces a weaker one still playing; a weaker one never cuts a stronger one short.
   */
  rumble(strong: number, weak: number, ms: number) {
    const act = (this.pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!act?.playEffect || this.strength <= 0) return;
    const now = performance.now();
    const level = Math.max(strong, weak);
    if (now < this.busyUntil && level <= this.level) return;
    this.level = level;
    this.busyUntil = now + ms;
    act.playEffect("dual-rumble", { duration: ms, strongMagnitude: Math.min(1, strong * this.strength), weakMagnitude: Math.min(1, weak * this.strength) }).catch(() => {});
  }
  private level = 0;

  /** The first connected pad's state, or null when none is plugged in. */
  poll(): PadState | null {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    const pad = [...pads].find((p): p is Gamepad => !!p && p.connected);
    this.pad = pad ?? null;
    if (!pad) { this.prev = []; return null; }
    const now = pad.buttons.map((b, i) => b.pressed || b.value > (i === PAD.LT || i === PAD.RT ? 0.35 : 0.5));
    const prev = this.prev;
    this.prev = now;
    const [mx, my] = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    const [lx, ly] = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    return {
      moveX: mx,
      moveY: -my,
      lookX: lx,
      lookY: ly,
      held: (b) => !!now[b],
      pressed: (b) => !!now[b] && !prev[b],
      active: mx !== 0 || my !== 0 || lx !== 0 || ly !== 0 || now.some(Boolean),
    };
  }
}

/** Look speed curve: gentle near the centre for aiming, fast at the edge for turning. */
export const lookCurve = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1.8);
