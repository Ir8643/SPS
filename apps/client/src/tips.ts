import { TOUCH } from "./touch.ts";

/** Short how-to-play tips for a player's first few matches. */
const KEYS = [
  "WASD to move, Shift to sprint. Double-tap Shift for a faster tactical sprint.",
  "Sprint, then press C to slide. Jump out of a slide to keep your speed.",
  "Jump into a ledge to mantle up, or over low cover to vault it.",
  "Right mouse to aim. G throws your lethal, Q your tactical.",
  "Chain kills for scorestreaks: Pulse Scan at 4, Sentry at 6, Mortar Barrage at 8, Overdrive at 10.",
  "Press Z or middle mouse to ping a spot or an enemy for your team. T opens quick chat.",
  "Green pads launch you up onto roofs. Jump into a zipline cable to ride it; jump or crouch to let go.",
  "Press I to inspect your gun, B to spray your calling card on a wall. Change keys any time in Controls.",
];
const TOUCHES = [
  "Left side: drag to move, push to the edge to sprint. Right side: drag to look.",
  "Hold SLIDE while sprinting to slide. JUMP into ledges to mantle up.",
  "AIM toggles sights. The FIRE button also works as a look pad.",
  "NADE throws your lethal, TAC your tactical. Badges show how many are left.",
  "Chain kills for scorestreaks: Pulse Scan at 4, Sentry at 6, Mortar Barrage at 8, Overdrive at 10.",
];

const KEY = "sps.tips";
const MATCHES = 3;

export class Tips {
  private el = document.getElementById("tip")!;
  private list = TOUCH ? TOUCHES : KEYS;
  private i = 0;
  private next = 4;
  private shownFor = 0;
  private active: boolean;

  constructor() {
    const seen = Number(localStorage.getItem(KEY) ?? 0);
    this.active = seen < MATCHES;
    if (this.active) localStorage.setItem(KEY, String(seen + 1));
    // Later matches start further along the list.
    this.i = Math.min(seen * 2, this.list.length - 1);
  }

  update(dt: number, playing: boolean) {
    if (!this.active) return;
    if (this.shownFor > 0) {
      this.shownFor -= dt;
      if (this.shownFor <= 0) this.el.classList.remove("on");
      return;
    }
    if (!playing) return;
    this.next -= dt;
    if (this.next > 0) return;
    const text = this.list[this.i++];
    if (!text) { this.active = false; return; }
    this.el.textContent = text;
    this.el.classList.add("on");
    this.shownFor = 7;
    this.next = 12;
  }

  dispose() { this.el.classList.remove("on"); }
}

export const resetTips = () => localStorage.removeItem(KEY);
