import type { WeaponClass } from "@sps/shared";

/** Tiny synthesized sound kit, no audio files to download. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.6;

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 1;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (this.master) this.master.gain.value = this.volume;
    return this.ctx;
  }

  /** The shared context, for the music player. */
  context(): AudioContext | null { return this.ensure(); }

  /** Call from a tap or key press: iOS keeps audio muted until then. */
  unlock() {
    const ctx = this.ensure();
    if (!ctx) return;
    const b = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(ctx.destination);
    src.start(0);
  }

  private burst(freq: number, q: number, dur: number, gain: number, pan = 0, delay = 0) {
    const ctx = this.ensure();
    if (!ctx || !this.noise || !this.master) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.master);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0, slideTo?: number) {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  shot(cls: WeaponClass, distance = 0, pan = 0) {
    const far = Math.max(0.12, 1 - distance / 60);
    const table: Record<WeaponClass, [number, number, number]> = {
      ar: [900, 0.8, 0.16], smg: [1300, 0.9, 0.11], lmg: [700, 0.7, 0.2], dmr: [600, 0.6, 0.28],
      sniper: [420, 0.5, 0.5], shotgun: [380, 0.5, 0.35], pistol: [1500, 1, 0.12], launcher: [200, 0.4, 0.6], melee: [2000, 2, 0.08],
    };
    const [f, q, d] = table[cls];
    this.burst(f, q, d, 0.9 * far, pan);
    this.tone(f / 8, d * 0.8, 0.4 * far, "triangle", 0, f / 20);
  }
  hit(head: boolean) { this.tone(head ? 1900 : 1200, 0.07, 0.35, "square"); if (head) this.tone(2600, 0.12, 0.2, "sine", 0.03); }
  kill() { this.tone(880, 0.09, 0.3, "triangle"); this.tone(1320, 0.14, 0.3, "triangle", 0.08); }
  hurt() { this.burst(300, 1, 0.15, 0.5); }
  boom(distance = 0) { const far = Math.max(0.15, 1 - distance / 80); this.burst(120, 0.3, 0.9, 1.2 * far); this.tone(60, 0.6, 0.6 * far, "sine", 0, 30); }
  reload() { this.tone(500, 0.04, 0.15, "square"); this.tone(350, 0.05, 0.15, "square", 0.25); }
  swing() { this.burst(2500, 0.7, 0.12, 0.3); }
  jump() { this.burst(400, 1, 0.06, 0.15); }
  /** Grabbing a zipline: a metal zing. */
  zip() { this.tone(1400, 0.5, 0.12, "sawtooth", 0, 900); this.burst(3000, 0.5, 0.45, 0.12); }
  /** Launch pad: a rising whoosh. */
  launch() { this.tone(180, 0.4, 0.28, "sine", 0, 760); this.burst(900, 0.6, 0.35, 0.22); }
  /** Spray can: a short hiss, quieter with distance. */
  spray(vol = 1) { this.burst(5200, 0.8, 0.45, 0.3 * vol); this.tone(2600, 0.04, 0.05 * vol, "square"); }
  /** Thunder: a low rumble that rolls in and out. */
  thunder(near = 0.5) {
    this.burst(90, 0.7, 2.4, 0.5 * near);
    this.burst(220, 0.9, 0.5, 0.35 * near * near);
    this.burst(60, 0.5, 3.2, 0.3 * near, 0, 0.25);
  }
  /** Grapple: a sharp "thwip" and the line paying out. */
  hook(vol = 1) { this.tone(1800, 0.08, 0.12 * vol, "square", 0, 600); this.burst(2400, 1.2, 0.25, 0.18 * vol); }
  mantle() { this.burst(600, 0.8, 0.12, 0.2); this.burst(250, 1, 0.08, 0.18); }
  /** Looping background bed for a map: wind, distant city or machine hum. Returns a stop function. */
  ambience(kind: "wind" | "city" | "hum" | "rain"): () => void {
    const ctx = this.ensure();
    if (!ctx || !this.noise || !this.master) return () => {};
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = kind === "hum" ? "lowpass" : kind === "rain" ? "highpass" : "bandpass";
    f.frequency.value = kind === "wind" ? 420 : kind === "city" ? 260 : kind === "rain" ? 1800 : 140;
    f.Q.value = kind === "wind" ? 0.6 : 0.4;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(kind === "hum" ? 0.05 : kind === "rain" ? 0.06 : 0.035, ctx.currentTime + 2);
    // Slow swell so the wind breathes.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = kind === "wind" ? 0.09 : 0.03;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = kind === "wind" ? 160 : 40;
    lfo.connect(lfoGain).connect(f.frequency);
    src.connect(f).connect(g).connect(this.master);
    let hum: OscillatorNode | null = null;
    if (kind === "hum") {
      hum = ctx.createOscillator();
      hum.frequency.value = 60;
      const hg = ctx.createGain();
      hg.gain.value = 0.012;
      hum.connect(hg).connect(g);
      hum.start();
    }
    src.start();
    lfo.start();
    return () => {
      const t = ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + 0.5);
      setTimeout(() => { src.stop(); lfo.stop(); hum?.stop(); }, 600);
    };
  }
  /** Falling-shell whistle, quieter with distance. */
  whistle(distance = 0) { const far = Math.max(0.2, 1 - distance / 45); this.tone(1800, 0.9, 0.12 * far, "sine", 0, 500); }
  streak(friendly: boolean) {
    if (friendly) { this.tone(660, 0.12, 0.25, "triangle"); this.tone(990, 0.2, 0.25, "triangle", 0.12); }
    else { this.tone(440, 0.25, 0.25, "sawtooth"); this.tone(330, 0.35, 0.25, "sawtooth", 0.25); }
  }
  slide() { this.burst(800, 0.4, 0.5, 0.25); }
  /** A footstep: a soft low thud with a little grit, panned toward its source. */
  step(vol: number, pan = 0) {
    if (vol < 0.02) return;
    this.burst(160 + Math.random() * 60, 1.2, 0.09, 0.55 * vol, pan);
    this.burst(1800 + Math.random() * 600, 1.5, 0.04, 0.12 * vol, pan);
  }
  click() { this.tone(700, 0.03, 0.15, "square"); }
  /** The Breach charge ticking; louder close up. */
  beep(vol: number) { this.tone(1500, 0.06, 0.25 * vol, "square"); }
  /** Two quick notes for a teammate's ping; lower and sharper for an enemy. */
  ping(enemy: boolean) { this.tone(enemy ? 880 : 1320, 0.09, 0.22, enemy ? "triangle" : "sine"); this.tone(enemy ? 660 : 1760, 0.12, 0.18, "sine", 0.08); }
  countdown(final: boolean) { this.tone(final ? 1100 : 660, 0.15, 0.3, "sine"); }
}
