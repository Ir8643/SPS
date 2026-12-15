/** Career profile: stats, XP and calling cards. Kept in localStorage, mirrored to Supabase when signed in. */

export interface Career {
  xp: number;
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  headshots: number;
  gearKills: number;
  knifeKills: number;
  bestStreak: number;
  /** Kills per weapon or gear id. */
  byWeapon: Record<string, number>;
  /** Totals for accuracy and damage on the profile. */
  shots?: number;
  hits?: number;
  damage?: number;
  card: string;
  unlocked: string[];
  /** Per-mode record: matches, wins, kills, deaths. */
  byMode?: Record<string, ModeRecord>;
}

export interface ModeRecord { matches: number; wins: number; kills: number; deaths: number }

export interface MatchStats {
  kills: number;
  deaths: number;
  headshots: number;
  gearKills: number;
  knifeKills: number;
  bestStreak: number;
  byWeapon: Record<string, number>;
  score: number;
  /** Kills while sliding, airborne or just after a mantle. */
  trickKills?: number;
  /** Shots fired, shots that landed, and damage dealt to others. */
  shots?: number;
  hits?: number;
  damage?: number;
}

export const emptyMatchStats = (): MatchStats => ({ kills: 0, deaths: 0, headshots: 0, gearKills: 0, knifeKills: 0, bestStreak: 0, byWeapon: {}, score: 0, trickKills: 0, shots: 0, hits: 0, damage: 0 });

const KEY = "sps.career";
const fresh = (): Career => ({
  xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, headshots: 0, gearKills: 0, knifeKills: 0, bestStreak: 0, byWeapon: {}, card: "dawn", unlocked: ["dawn"],
});

export function loadCareer(): Career {
  try { return { ...fresh(), ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Career>) }; } catch { return fresh(); }
}
export function saveCareer(c: Career) { localStorage.setItem(KEY, JSON.stringify(c)); }

/** XP needed to go from level n to n+1. */
export const xpForLevel = (n: number) => 800 + n * 200;
/** The top career level, and the total XP it takes to reach it. */
export const MAX_LEVEL = 99;
export const xpToReach = (level: number) => { let t = 0; for (let n = 1; n < level; n++) t += xpForLevel(n); return t; };

export function levelOf(xp: number): { level: number; into: number; need: number } {
  let level = 1, left = xp;
  while (left >= xpForLevel(level) && level < MAX_LEVEL) { left -= xpForLevel(level); level++; }
  return { level, into: left, need: xpForLevel(level) };
}

export function favouriteWeapon(c: Career): string | null {
  let best: string | null = null, n = 0;
  for (const [k, v] of Object.entries(c.byWeapon)) if (v > n) { best = k; n = v; }
  return best;
}

/** Calling cards: procedural art, unlocked by challenges. */
export interface CardDef {
  id: string;
  name: string;
  how: string;
  unlocked: (c: Career) => boolean;
  /** Two gradient colours and a pattern. */
  colors: [string, string];
  pattern: "rays" | "grid" | "waves" | "chevrons" | "rings" | "shards" | "dots" | "stripes";
  emblem: string;
}

export const CARDS: CardDef[] = [
  { id: "dawn", name: "Dawn Patrol", how: "Starter card", unlocked: () => true, colors: ["#f97316", "#7c2d12"], pattern: "rays", emblem: "◆" },
  { id: "rookie", name: "Boots On", how: "Finish a match", unlocked: (c) => c.matches >= 1, colors: ["#64748b", "#1e293b"], pattern: "grid", emblem: "★" },
  { id: "tide", name: "Riptide", how: "Get 25 kills", unlocked: (c) => c.kills >= 25, colors: ["#06b6d4", "#0c4a6e"], pattern: "waves", emblem: "≈" },
  { id: "marksman", name: "Dead Center", how: "Land 25 headshots", unlocked: (c) => c.headshots >= 25, colors: ["#ef4444", "#450a0a"], pattern: "rings", emblem: "◎" },
  { id: "victor", name: "Laurel", how: "Win 5 matches", unlocked: (c) => c.wins >= 5, colors: ["#facc15", "#713f12"], pattern: "chevrons", emblem: "♛" },
  { id: "demo", name: "Shrapnel", how: "Get 10 kills with gear or barrels", unlocked: (c) => c.gearKills >= 10, colors: ["#a3e635", "#1a2e05"], pattern: "shards", emblem: "✸" },
  { id: "blade", name: "Cold Steel", how: "Get 5 knife or melee kills", unlocked: (c) => c.knifeKills >= 5, colors: ["#e2e8f0", "#334155"], pattern: "stripes", emblem: "†" },
  { id: "streak", name: "Heatwave", how: "Get a 5 kill streak", unlocked: (c) => c.bestStreak >= 5, colors: ["#fb7185", "#4c0519"], pattern: "rays", emblem: "✦" },
  { id: "century", name: "Centurion", how: "Get 100 kills", unlocked: (c) => c.kills >= 100, colors: ["#a78bfa", "#2e1065"], pattern: "dots", emblem: "Ⅽ" },
  { id: "veteran", name: "Old Guard", how: "Reach level 10", unlocked: (c) => levelOf(c.xp).level >= 10, colors: ["#94a3b8", "#0f172a"], pattern: "chevrons", emblem: "✪" },
  { id: "untouchable", name: "Untouchable", how: "Get a 10 kill streak", unlocked: (c) => c.bestStreak >= 10, colors: ["#22d3ee", "#164e63"], pattern: "shards", emblem: "∞" },
  { id: "marathon", name: "Long Haul", how: "Play 25 matches", unlocked: (c) => c.matches >= 25, colors: ["#34d399", "#064e3b"], pattern: "waves", emblem: "⟁" },
];

export const cardDef = (id: string) => CARDS.find((c) => c.id === id) ?? CARDS[0]!;

/** Add a finished match to the career; returns XP earned and any newly unlocked cards. */
export function recordMatch(c: Career, m: MatchStats, won: boolean, mode?: string): { xp: number; newCards: CardDef[] } {
  if (mode) {
    c.byMode ??= {};
    const r = (c.byMode[mode] ??= { matches: 0, wins: 0, kills: 0, deaths: 0 });
    r.matches++;
    if (won) r.wins++;
    r.kills += m.kills;
    r.deaths += m.deaths;
  }
  const xp = 150 + m.kills * 60 + m.headshots * 20 + (won ? 300 : 0) + Math.min(400, Math.round(m.score / 5));
  c.xp += xp;
  c.matches++;
  if (won) c.wins++;
  c.kills += m.kills;
  c.deaths += m.deaths;
  c.headshots += m.headshots;
  c.gearKills += m.gearKills;
  c.knifeKills += m.knifeKills;
  c.bestStreak = Math.max(c.bestStreak, m.bestStreak);
  for (const [k, v] of Object.entries(m.byWeapon)) c.byWeapon[k] = (c.byWeapon[k] ?? 0) + v;
  c.shots = (c.shots ?? 0) + (m.shots ?? 0);
  c.hits = (c.hits ?? 0) + (m.hits ?? 0);
  c.damage = (c.damage ?? 0) + (m.damage ?? 0);
  const newCards = CARDS.filter((d) => !c.unlocked.includes(d.id) && d.unlocked(c));
  c.unlocked.push(...newCards.map((d) => d.id));
  saveCareer(c);
  return { xp, newCards };
}

/** Hit rate as a whole percent, or "-" before any shots. */
export const accuracy = (shots = 0, hits = 0) => (shots ? `${Math.round((100 * Math.min(hits, shots)) / shots)}%` : "-");

/** Draw a calling card into a canvas (any size, drawn at 3:1). */
export function drawCard(canvas: HTMLCanvasElement, id: string, name: string, level: number) {
  const d = cardDef(id);
  const W = canvas.width, H = canvas.height;
  const g = canvas.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, d.colors[0]);
  grad.addColorStop(1, d.colors[1]);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  g.save();
  g.globalAlpha = 0.18;
  g.strokeStyle = g.fillStyle = "#fff";
  g.lineWidth = Math.max(1, H / 40);
  const seed = [...id].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const rnd = (i: number) => { const x = Math.sin(seed * 9.13 + i * 78.233) * 43758.5453; return x - Math.floor(x); };
  switch (d.pattern) {
    case "rays":
      for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; g.beginPath(); g.moveTo(W * 0.8, H * 0.5); g.lineTo(W * 0.8 + Math.cos(a) * W, H * 0.5 + Math.sin(a) * W); g.stroke(); }
      break;
    case "grid":
      for (let x = 0; x < W; x += H / 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      for (let y = 0; y < H; y += H / 5) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      break;
    case "waves":
      for (let k = 0; k < 7; k++) { g.beginPath(); for (let x = 0; x <= W; x += 4) g.lineTo(x, (k + 0.5) * (H / 7) + Math.sin(x / (H / 3) + k) * H * 0.05); g.stroke(); }
      break;
    case "chevrons":
      for (let x = -H; x < W + H; x += H / 2.5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H / 2, H / 2); g.lineTo(x, H); g.stroke(); }
      break;
    case "rings":
      for (let r = H * 0.15; r < W; r += H * 0.18) { g.beginPath(); g.arc(W * 0.82, H * 0.5, r, 0, Math.PI * 2); g.stroke(); }
      break;
    case "shards":
      for (let i = 0; i < 26; i++) { g.beginPath(); const x = rnd(i) * W, y = rnd(i + 50) * H, s = H * (0.1 + rnd(i + 99) * 0.3); g.moveTo(x, y - s); g.lineTo(x + s * 0.4, y); g.lineTo(x, y + s); g.lineTo(x - s * 0.4, y); g.closePath(); g.fill(); }
      break;
    case "dots":
      for (let x = H / 10; x < W; x += H / 6) for (let y = H / 10; y < H; y += H / 6) { g.beginPath(); g.arc(x, y, H / 30, 0, Math.PI * 2); g.fill(); }
      break;
    case "stripes":
      for (let x = -H; x < W; x += H / 4) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H, 0); g.stroke(); }
      break;
  }
  g.restore();
  // Emblem, name and level.
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.font = `900 ${H * 0.62}px system-ui`;
  g.textAlign = "right";
  g.textBaseline = "middle";
  g.globalAlpha = 0.35;
  g.fillText(d.emblem, W - H * 0.15, H * 0.55);
  g.globalAlpha = 1;
  g.textAlign = "left";
  g.shadowColor = "rgba(0,0,0,0.6)";
  g.shadowBlur = H / 12;
  g.font = `800 ${H * 0.3}px system-ui`;
  g.fillText(name, H * 0.18, H * 0.42, W * 0.7);
  g.font = `700 ${H * 0.16}px system-ui`;
  g.fillStyle = "rgba(255,255,255,0.8)";
  g.fillText(level > 0 ? `LV ${level}  ·  ${d.name.toUpperCase()}` : d.name.toUpperCase(), H * 0.18, H * 0.74, W * 0.7);
}

/** A data URL of a card, for <img> tags in lists. */
export function cardUrl(id: string, name: string, level: number, w = 300): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = Math.round(w / 3);
  drawCard(c, id, name, level);
  return c.toDataURL();
}
