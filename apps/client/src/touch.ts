/**
 * On-screen controls for phones and tablets: a floating move stick on the left,
 * drag-to-look on the right, and thumb buttons. Sprint kicks in when the stick
 * is pushed to the edge. Dragging from the fire button also aims.
 */

export const TOUCH = typeof window !== "undefined" &&
  (new URLSearchParams(location.search).has("touch") || matchMedia("(pointer: coarse)").matches);

type Hold = "fire" | "ads" | "jump" | "crouch";
type Tap = "reload" | "melee" | "swap" | "lethal" | "tactical" | "pause" | "board" | "ping" | "chat";

const BUTTONS: Array<{ id: Hold | Tap; label: string; x: number; y: number; size?: number; hold?: boolean; toggle?: boolean }> = [
  { id: "fire", label: "FIRE", x: 120, y: 120, size: 84, hold: true },
  { id: "jump", label: "JUMP", x: 40, y: 60, size: 62, hold: true },
  { id: "crouch", label: "SLIDE", x: 40, y: 140, size: 56, hold: true },
  { id: "ads", label: "AIM", x: 210, y: 70, size: 60, toggle: true },
  { id: "reload", label: "R", x: 120, y: 30, size: 48 },
  { id: "swap", label: "SWAP", x: 50, y: 215, size: 46 },
  { id: "melee", label: "MELEE", x: 120, y: 210, size: 46 },
  { id: "lethal", label: "NADE", x: 200, y: 165, size: 44 },
  { id: "tactical", label: "TAC", x: 270, y: 130, size: 44 },
]

export class TouchControls {
  readonly root = document.createElement("div");
  moveX = 0;
  moveY = 0;
  held = { fire: false, ads: false, jump: false, crouch: false };
  private taps = new Set<Tap>();
  private lookDX = 0;
  private lookDY = 0;
  private stick: { id: number; ox: number; oy: number } | null = null;
  private lookers = new Map<number, { x: number; y: number }>();
  private knob = document.createElement("div");
  private base = document.createElement("div");

  /** scale: button size and spacing, 0.8 to 1.3. */
  constructor(scale = 1) {
    this.root.id = "touch";
    this.base.className = "t-stick";
    this.knob.className = "t-knob";
    this.base.appendChild(this.knob);
    this.base.hidden = true;
    this.root.appendChild(this.base);
    const top = document.createElement("div");
    top.className = "t-top";
    for (const [id, label] of [["chat", "✉"], ["ping", "◎"], ["pause", "II"], ["board", "☰"]] as const) {
      const b = document.createElement("button");
      b.textContent = label;
      b.onpointerdown = (e) => { e.stopPropagation(); this.taps.add(id); };
      top.appendChild(b);
    }
    this.root.appendChild(top);
    for (const def of BUTTONS) {
      const b = document.createElement("div");
      b.className = `t-btn t-${def.id}`;
      b.textContent = def.label;
      const s = (def.size ?? 56) * scale, x = def.x * scale, y = def.y * scale;
      Object.assign(b.style, { right: `calc(${x - s / 2 + 14}px + var(--sr))`, bottom: `calc(${y - s / 2 + 14}px + var(--sb))`, width: `${s}px`, height: `${s}px`, fontSize: `${Math.round(11 * Math.min(1.2, scale))}px` });
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.setPointerCapture(e.pointerId);
        if (def.toggle) { this.held.ads = !this.held.ads; b.classList.toggle("on", this.held.ads); return; }
        if (def.hold) this.held[def.id as Hold] = true;
        else this.taps.add(def.id as Tap);
        b.classList.add("on");
        // The fire button doubles as a look pad.
        if (def.id === "fire") this.lookers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      });
      b.addEventListener("pointermove", (e) => { if (def.id === "fire") this.moveLook(e); });
      const up = (e: PointerEvent) => {
        if (def.toggle) return;
        if (def.hold) this.held[def.id as Hold] = false;
        b.classList.remove("on");
        this.lookers.delete(e.pointerId);
      };
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
      this.root.appendChild(b);
    }
    // Free area: left half moves, right half looks.
    this.root.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (e.clientX < innerWidth * 0.42 && !this.stick) {
        this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
        Object.assign(this.base.style, { left: `${e.clientX - 60}px`, top: `${e.clientY - 60}px` });
        this.base.hidden = false;
        this.knob.style.transform = "";
      } else {
        this.lookers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      this.root.setPointerCapture(e.pointerId);
    });
    this.root.addEventListener("pointermove", (e) => {
      if (this.stick?.id === e.pointerId) {
        let dx = e.clientX - this.stick.ox, dy = e.clientY - this.stick.oy;
        const len = Math.hypot(dx, dy), max = 55;
        if (len > max) { dx *= max / len; dy *= max / len; }
        this.moveX = dx / max;
        this.moveY = -dy / max;
        this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.knob.classList.toggle("sprint", len > max * 1.15);
      } else this.moveLook(e);
    });
    const end = (e: PointerEvent) => {
      if (this.stick?.id === e.pointerId) {
        this.stick = null;
        this.moveX = this.moveY = 0;
        this.base.hidden = true;
        this.knob.classList.remove("sprint");
      }
      this.lookers.delete(e.pointerId);
    };
    this.root.addEventListener("pointerup", end);
    this.root.addEventListener("pointercancel", end);
  }

  private moveLook(e: PointerEvent) {
    const l = this.lookers.get(e.pointerId);
    if (!l) return;
    this.lookDX += e.clientX - l.x;
    this.lookDY += e.clientY - l.y;
    l.x = e.clientX;
    l.y = e.clientY;
  }

  private counts = "";
  /** Show how many grenades and tacticals are left on their buttons. */
  setCounts(lethal: number, tactical: number) {
    const key = `${lethal}/${tactical}`;
    if (key === this.counts) return;
    this.counts = key;
    for (const [id, n] of [["lethal", lethal], ["tactical", tactical]] as const) {
      const b = this.root.querySelector<HTMLElement>(`.t-${id}`);
      if (!b) continue;
      let badge = b.querySelector<HTMLElement>(".n");
      if (!badge) { badge = document.createElement("span"); badge.className = "n"; b.appendChild(badge); }
      badge.textContent = String(n);
      b.classList.toggle("empty", n === 0);
    }
  }

  get sprint() { return this.knob.classList.contains("sprint") && this.moveY > 0.5; }

  /** Look movement since the last call, in pixels. */
  takeLook(): [number, number] {
    const r: [number, number] = [this.lookDX, this.lookDY];
    this.lookDX = this.lookDY = 0;
    return r;
  }

  take(t: Tap): boolean { return this.taps.delete(t); }

  reset() {
    this.held = { fire: false, ads: false, jump: false, crouch: false };
    this.taps.clear();
    this.lookers.clear();
    this.stick = null;
    this.moveX = this.moveY = 0;
    this.base.hidden = true;
    for (const b of this.root.querySelectorAll(".on")) b.classList.remove("on");
  }

  dispose() { this.root.remove(); }
}
