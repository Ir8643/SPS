export type ModeId = "tdm" | "ffa" | "range" | "harvest" | "hotzone" | "gungame" | "teamgungame" | "slipstream" | "infected" | "elimination" | "oneshot";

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
  slipstream: { id: "slipstream", name: "Slipstream", teams: true, scoreLimit: 60, timeLimit: 480, blurb: "TDM where kills while sliding, in the air or after a mantle count double. First to 60." },
};
/** One Shot: lives per player, and the gun everyone carries. */
export const ONESHOT = { lives: 3, weapon: "warden", knife: "knife" } as const;

export const MODE_IDS = Object.keys(MODES) as ModeId[];
