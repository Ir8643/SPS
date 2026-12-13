/** Rebindable keyboard actions. Each has one key you can change plus fixed alternates (arrows, right-side keys). */
export type Action = "forward" | "back" | "left" | "right" | "jump" | "sprint" | "crouch" | "reload" | "melee" | "lethal" | "tactical" | "inspect" | "ping" | "chat" | "spray" | "use" | "slot1" | "slot2";

export const ACTIONS: { id: Action; label: string; key: string; alt: string[] }[] = [
  { id: "forward", label: "Move forward", key: "KeyW", alt: ["ArrowUp"] },
  { id: "back", label: "Move back", key: "KeyS", alt: ["ArrowDown"] },
  { id: "left", label: "Move left", key: "KeyA", alt: ["ArrowLeft"] },
  { id: "right", label: "Move right", key: "KeyD", alt: ["ArrowRight"] },
  { id: "jump", label: "Jump / mantle", key: "Space", alt: [] },
  { id: "sprint", label: "Sprint (double-tap: tactical)", key: "ShiftLeft", alt: ["ShiftRight"] },
  { id: "crouch", label: "Crouch / slide", key: "KeyC", alt: ["ControlLeft"] },
  { id: "reload", label: "Reload", key: "KeyR", alt: [] },
  { id: "melee", label: "Melee", key: "KeyV", alt: ["KeyF"] },
  { id: "lethal", label: "Lethal gear", key: "KeyG", alt: [] },
  { id: "tactical", label: "Tactical gear", key: "KeyQ", alt: [] },
  { id: "inspect", label: "Inspect weapon", key: "KeyI", alt: [] },
  { id: "ping", label: "Ping (team modes)", key: "KeyZ", alt: [] },
  { id: "chat", label: "Quick chat", key: "KeyT", alt: [] },
  { id: "spray", label: "Spray tag", key: "KeyB", alt: [] },
  { id: "use", label: "Pick up gun", key: "KeyE", alt: [] },
  { id: "slot1", label: "Primary weapon", key: "Digit1", alt: [] },
  { id: "slot2", label: "Secondary weapon", key: "Digit2", alt: [] },
];

export type KeyMap = Partial<Record<Action, string>>;
/** Keys the game keeps for itself. */
export const RESERVED = new Set(["Escape", "Tab", "F3"]);

export class Keys {
  private map = new Map<Action, string[]>();
  constructor(custom: KeyMap = {}) { this.set(custom); }
  set(custom: KeyMap) {
    for (const a of ACTIONS) this.map.set(a.id, [custom[a.id] ?? a.key, ...a.alt]);
  }
  key(action: Action) { return this.map.get(action)![0]!; }
  is(action: Action, code: string) { return this.map.get(action)!.includes(code); }
  held(action: Action, down: Set<string>) { return this.map.get(action)!.some((c) => down.has(c)); }
}

/** "KeyW" -> "W", "ShiftLeft" -> "Left Shift". */
export function keyName(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Arrow")) return `${code.slice(5)} arrow`;
  const m = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code);
  if (m) return `${m[2]} ${m[1] === "Control" ? "Ctrl" : m[1]}`;
  if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`;
  return code;
}
