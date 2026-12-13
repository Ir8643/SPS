/** Match announcer: short original lines spoken with the browser's speech synthesis. */
export type Line =
  | "start" | "lead" | "lost" | "double" | "triple" | "multi" | "streak3" | "streak5" | "streak7"
  | "headshot" | "lastkill" | "win" | "lose" | "draw" | "revenge" | "firstblood"
  | "pulseFriendly" | "pulseEnemy" | "mortarFriendly" | "mortarEnemy" | "overdriveFriendly" | "overdriveEnemy" | "sentryFriendly" | "sentryEnemy" | "zoneMoved" | "zoneOurs" | "zoneLost" | "flagOurs" | "flagLost" | "flagNeutral" | "chargeOurs" | "chargeTheirs" | "defusedOurs" | "defusedTheirs" | "blownOurs" | "blownTheirs"
  | "beaconTaken" | "beaconGrabbed" | "beaconHome" | "beaconLost" | "beaconScored"
  | "roundWon" | "roundLost" | "roundDraw" | "lastAlive";

const TEXT: Record<Line, string[]> = {
  start: ["Lock and load.", "Match live. Move up."],
  lead: ["We have the lead."],
  lost: ["Lead lost. Push back."],
  double: ["Double down!"],
  triple: ["Triple threat!"],
  multi: ["Wipeout!"],
  streak3: ["Three and counting."],
  streak5: ["Five straight. On fire."],
  streak7: ["Seven down. Untouchable."],
  headshot: ["Clean shot."],
  lastkill: ["One more takes it."],
  win: ["Victory. Well fought."],
  lose: ["Defeat. Regroup."],
  draw: ["Dead even."],
  revenge: ["Payback."],
  firstblood: ["First down."],
  pulseFriendly: ["Pulse scan online. Enemies marked."],
  pulseEnemy: ["Enemy scan. They can see us."],
  mortarFriendly: ["Mortars inbound on hostiles."],
  mortarEnemy: ["Incoming mortars! Get clear!"],
  overdriveFriendly: ["Overdrive engaged. Go."],
  sentryFriendly: ["Sentry deployed. It has our back."],
  sentryEnemy: ["Enemy sentry up. Use explosives."],
  overdriveEnemy: ["Enemy in overdrive. Careful."],
  zoneMoved: ["Zone is moving. Reposition."],
  zoneOurs: ["Zone secured."],
  zoneLost: ["They have the zone. Take it back."],
  flagOurs: ["Point secured.", "We have the point."],
  flagLost: ["We lost a point.", "They took a point."],
  flagNeutral: ["Point neutralized."],
  chargeOurs: ["Charge is down. Hold the site."],
  chargeTheirs: ["They planted the charge. Get it defused."],
  defusedOurs: ["Charge defused. Nice work."],
  defusedTheirs: ["They defused our charge."],
  blownOurs: ["Target destroyed."],
  blownTheirs: ["We lost the site."],
  beaconTaken: ["They have our beacon. Stop the carrier."],
  beaconGrabbed: ["We have their beacon. Cover the carrier."],
  beaconHome: ["Our beacon is home."],
  beaconLost: ["They scored on us."],
  beaconScored: ["Beacon delivered. Point to us.", "Capture! Nice run."],
  roundWon: ["Round is ours.", "Squad wiped. Round won."],
  roundLost: ["We lost the round. Reset."],
  roundDraw: ["Round drawn."],
  lastAlive: ["You are the last one standing. Make it count."],
};

export class Announcer {
  enabled = true;
  /** Show each line as on-screen text too (works with the voice off). */
  subtitles = false;
  private voice: SpeechSynthesisVoice | null = null;
  private last = 0;

  constructor() {
    const pick = () => {
      const voices = speechSynthesis.getVoices();
      this.voice = voices.find((v) => /en[-_](US|GB)/i.test(v.lang) && /male|daniel|alex|google uk english male/i.test(v.name))
        ?? voices.find((v) => v.lang.startsWith("en")) ?? null;
    };
    if (typeof speechSynthesis !== "undefined") {
      pick();
      speechSynthesis.addEventListener?.("voiceschanged", pick);
    }
  }

  /** iOS only allows speech after a first utterance inside a user gesture. */
  unlock() {
    if (typeof speechSynthesis === "undefined") return;
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  say(line: Line, volume = 0.8) {
    const speak = this.enabled && typeof speechSynthesis !== "undefined";
    if (!speak && !this.subtitles) return;
    const now = performance.now();
    // Bigger moments interrupt smaller ones; otherwise do not talk over ourselves.
    const big = line === "win" || line === "lose" || line === "draw" || line === "multi" || line === "streak7";
    if (!big && now - this.last < 1200) return;
    this.last = now;
    const options = TEXT[line];
    const text = options[Math.floor(Math.random() * options.length)] ?? "";
    if (this.subtitles) this.caption(text);
    if (!speak) return;
    if (big) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.rate = 1.05;
    u.pitch = 0.8;
    u.volume = volume;
    speechSynthesis.speak(u);
  }

  private hide = 0;
  private caption(text: string) {
    const el = typeof document !== "undefined" ? document.getElementById("subtitle") : null;
    if (!el) return;
    el.textContent = text;
    el.classList.add("on");
    clearTimeout(this.hide);
    this.hide = window.setTimeout(() => el.classList.remove("on"), 2600);
  }
}

export const announcer = new Announcer();
