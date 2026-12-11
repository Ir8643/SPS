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
  slide() { this.burst(800, 0.4, 0.5, 0.25); }
  click() { this.tone(700, 0.03, 0.15, "square"); }
  countdown(final: boolean) { this.tone(final ? 1100 : 660, 0.15, 0.3, "sine"); }
}
