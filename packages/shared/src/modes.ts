export type ModeId = "tdm" | "ffa" | "range" | "harvest" | "hotzone" | "gungame" | "teamgungame" | "slipstream" | "infected" | "elimination" | "oneshot" | "parkour" | "juggernaut" | "strongholds" | "breach" | "relay";

export interface ModeInfo {
  id: ModeId;
  name: string;
  teams: boolean;
  scoreLimit: number;
  timeLimit: number; // seconds
  blurb: string;
}

export const MODES: Record<ModeId, ModeInfo> = {
  tdm: { id: "tdm", name: "Team Deathmatch", teams: true, scoreLimit: 40, timeLimit: 480, blurb: "Kill the other team. First to 40 kills." },
  ffa: { id: "ffa", name: "Free-for-all", teams: false, scoreLimit: 20, timeLimit: 480, blurb: "Everyone for themselves. First to 20 kills." },
  range: { id: "range", name: "Firing Range", teams: false, scoreLimit: 999, timeLimit: 1800, blurb: "Practice on moving targets. They don't shoot back." },
  harvest: { id: "harvest", name: "Harvest", teams: true, scoreLimit: 40, timeLimit: 600, blurb: "Kills drop a power core. Grab enemy cores to score, grab your team's to deny. First to 40." },
  hotzone: { id: "hotzone", name: "Hotzone", teams: true, scoreLimit: 150, timeLimit: 600, blurb: "Hold the glowing zone alone to score a point a second. It moves every minute. First to 150." },
  gungame: { id: "gungame", name: "Gun Game", teams: false, scoreLimit: 16, timeLimit: 600, blurb: "Every kill gives you the next gun. Finish with a knife kill. Getting knifed sets you back." },
  teamgungame: { id: "teamgungame", name: "Team Gun Game", teams: true, scoreLimit: 16, timeLimit: 600, blurb: "Gun Game, but your team shares the ladder." },
  infected: { id: "infected", name: "Infected", teams: true, scoreLimit: 0, timeLimit: 240, blurb: "One player starts infected: fast, knife only. Everyone they kill joins them. Survive to the end to win." },
  elimination: { id: "elimination", name: "Elimination", teams: true, scoreLimit: 4, timeLimit: 900, blurb: "No respawns. Wipe the other team to win the round. First to 4 rounds. The dead spectate their team." },
  oneshot: { id: "oneshot", name: "One Shot", teams: false, scoreLimit: 0, timeLimit: 480, blurb: "Everyone gets a Warden .357 with one round and a knife. Every hit kills. A kill earns a round. Three lives: last one standing wins." },
  parkour: { id: "parkour", name: "Parkour", teams: false, scoreLimit: 0, timeLimit: 1800, blurb: "Race the checkpoint rings: pads, ziplines and mantles. Beat your best time. No damage, no bots. R restarts the run." },
  juggernaut: { id: "juggernaut", name: "Juggernaut", teams: false, scoreLimit: 15, timeLimit: 600, blurb: "One player is the Juggernaut: 450 health, a belt-fed gun, always on radar. Only the Juggernaut scores, a point a kill. Kill the Juggernaut to take over. First to 15." },
  strongholds: { id: "strongholds", name: "Strongholds", teams: true, scoreLimit: 200, timeLimit: 600, blurb: "Capture points A, B and C by standing on them. Each point you hold scores a point a second. First to 200." },
  breach: { id: "breach", name: "Breach", teams: true, scoreLimit: 4, timeLimit: 900, blurb: "No respawns. Attackers plant a charge at site A or B (hold E); defenders stop them or defuse it. Wipe the other team to win too. Sides swap every round. First to 4 rounds." },
  relay: { id: "relay", name: "Relay", teams: true, scoreLimit: 3, timeLimit: 600, blurb: "Grab the enemy beacon from their base and carry it to yours. Your own beacon must be home to score. Kill a carrier to drop it; touch your dropped beacon to send it home. First to 3." },
  slipstream: { id: "slipstream", name: "Slipstream", teams: true, scoreLimit: 60, timeLimit: 480, blurb: "TDM where kills while sliding, in the air or after a mantle count double. First to 60." },
};
/** How the lobby groups modes. Every mode is in exactly one group. */
export const MODE_GROUPS: Array<{ name: string; modes: ModeId[] }> = [
  { name: "Team", modes: ["tdm", "slipstream", "strongholds", "relay", "hotzone", "harvest", "elimination", "breach", "teamgungame"] },
  { name: "Free-for-all", modes: ["ffa", "gungame", "oneshot", "juggernaut"] },
  { name: "Party", modes: ["infected"] },
  { name: "Practice", modes: ["parkour", "range"] },
];

/** Lobby mutators: a twist on top of any mode. */
export type Mutator = "none" | "lowgrav" | "headshots" | "snipers" | "pistols" | "turbo" | "vampire" | "bottomless";
export const MUTATORS: Record<Mutator, { name: string; blurb: string }> = {
  none: { name: "None", blurb: "" },
  lowgrav: { name: "Low gravity", blurb: "Gravity at 45%: huge jumps and long slides off ledges." },
  headshots: { name: "Headshots only", blurb: "Guns only hurt on headshots. Knives and explosives still work." },
  snipers: { name: "Snipers only", blurb: "Everyone carries a sniper rifle and a knife." },
  pistols: { name: "Pistols only", blurb: "Everyone carries a pistol and a knife." },
  turbo: { name: "Turbo", blurb: "Everyone moves 25% faster." },
  vampire: { name: "Vampire", blurb: "Every kill heals you to full." },
  bottomless: { name: "Bottomless gear", blurb: "Your lethal and tactical refill every 8 seconds." },
};
export const MUTATOR_IDS = Object.keys(MUTATORS) as Mutator[];
/** Gravity multiplier under a mutator (pad arcs always use normal gravity). */
export const gravityFor = (m: Mutator | undefined) => (m === "lowgrav" ? 0.45 : 1);
/** Movement speed multiplier under a mutator. */
export const speedFor = (m: Mutator | undefined) => (m === "turbo" ? 1.25 : 1);
/** Bottomless gear: seconds between refills. */
export const GEAR_REFILL = 8;

/** Lobby option: shorter or longer matches. Scales the time limit and, where it makes sense, the score limit. */
export type MatchLength = "short" | "normal" | "long";
export const MATCH_LENGTHS: Record<MatchLength, { name: string; mult: number }> = {
  short: { name: "Short", mult: 0.5 },
  normal: { name: "Normal", mult: 1 },
  long: { name: "Long", mult: 1.5 },
};
export const MATCH_LENGTH_IDS = Object.keys(MATCH_LENGTHS) as MatchLength[];
/** Modes whose score limit is not a target to scale: ladders, practice and last-one-standing modes. */
const FIXED_SCORE: readonly ModeId[] = ["gungame", "teamgungame", "range", "infected", "oneshot", "parkour"];

/** Score and time limits for a mode at a match length. Time is rounded to 30 s. */
export function modeLimits(mode: ModeId, length: MatchLength = "normal"): { scoreLimit: number; timeLimit: number } {
  const info = MODES[mode];
  const k = MATCH_LENGTHS[length]?.mult ?? 1;
  if (k === 1 || mode === "range" || mode === "parkour") return { scoreLimit: info.scoreLimit, timeLimit: info.timeLimit };
  return {
    scoreLimit: FIXED_SCORE.includes(mode) ? info.scoreLimit : Math.max(1, Math.round(info.scoreLimit * k)),
    timeLimit: Math.max(60, Math.round((info.timeLimit * k) / 30) * 30),
  };
}

/** Round modes: no respawns inside a round, the dead spectate. */
export const isRoundMode = (mode: ModeId) => mode === "elimination" || mode === "breach";

/** Juggernaut: health, speed and the gun the Juggernaut carries. */
export const JUGG = { hp: 450, speed: 0.95, weapon: "bulwark" } as const;

/** One Shot: lives per player, and the gun everyone carries. */
export const ONESHOT = { lives: 3, weapon: "warden", knife: "knife" } as const;

export const MODE_IDS = Object.keys(MODES) as ModeId[];
