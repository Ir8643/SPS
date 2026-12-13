/**
 * Original procedural soundtrack, synthesized live with Web Audio: no files.
 * A small step sequencer plays chord pads, bass, an arpeggio and drums.
 * Voices are short-lived and few, so it stays cheap on phones.
 */
export type Track = "menu" | "match" | "tense";

interface Song {
  bpm: number;
  /** Chords as MIDI roots plus intervals, one per bar. */
  chords: { root: number; tones: number[] }[];
  pad: number;
  bass: { pattern: string; gain: number };
  arp?: { pattern: number[]; gain: number; octave: number; cutoff: number };
  kick?: string;
  snare?: string;
  hat?: { pattern: string; gain: number };
  level: number;
}

const m7 = [0, 3, 7, 10], M7 = [0, 4, 7, 11], sus = [0, 5, 7, 10], add9 = [0, 3, 7, 14], maj = [0, 4, 7, 12], min = [0, 3, 7, 12];

// Patterns: 16 steps per bar. "x" hit, "." rest, "o" soft hit.
export const SONGS: Record<Track, Song> = {
  menu: {
    bpm: 92,
    chords: [{ root: 45, tones: add9 }, { root: 41, tones: M7 }, { root: 38, tones: m7 }, { root: 40, tones: sus }],
    pad: 0.06,
    bass: { pattern: "x.....x...x.....", gain: 0.11 },
    arp: { pattern: [0, 2, 1, 3, 2, 1, 3, 2], gain: 0.035, octave: 24, cutoff: 2600 },
    kick: "x.........x.....",
    hat: { pattern: "..o...o...o...oo", gain: 0.012 },
    level: 1,
  },
  match: {
    bpm: 116,
    chords: [{ root: 38, tones: min }, { root: 34, tones: maj }, { root: 43, tones: min }, { root: 45, tones: sus }],
    pad: 0.035,
    bass: { pattern: "x.x.x.xox.x.x.xo", gain: 0.08 },
    hat: { pattern: "..x...x...x...x.", gain: 0.01 },
    kick: "x.......x.......",
    level: 0.55,
  },
  tense: {
    bpm: 128,
    chords: [{ root: 38, tones: min }, { root: 39, tones: maj }, { root: 38, tones: min }, { root: 36, tones: sus }],
    pad: 0.04,
    bass: { pattern: "xoxoxoxoxoxoxoxo", gain: 0.085 },
    arp: { pattern: [0, 1, 2, 3, 2, 1, 0, 2], gain: 0.025, octave: 24, cutoff: 3400 },
    kick: "x...x...x...x...",
    snare: "....x.......x..o",
    hat: { pattern: "xoxoxoxoxoxoxoxo", gain: 0.012 },
    level: 0.6,
  },
};

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

export class Music {
  volume = 0.45;
  private track: Track | null = null;
  private out: GainNode | null = null;
  private timer = 0;
  private next = 0;
  private step = 0;
  private noise: AudioBuffer | null = null;

  constructor(private ctx: () => AudioContext | null) {}

  get playing(): Track | null { return this.track; }

  setVolume(v: number) {
    this.volume = v;
    const c = this.ctx();
    if (c && this.out && this.track) this.out.gain.setTargetAtTime(SONGS[this.track].level * v, c.currentTime, 0.1);
    if (v <= 0) this.stop();
  }

  play(track: Track) {
    if (track === this.track || this.volume <= 0) return;
    const c = this.ctx();
    if (!c) return;
    this.fadeOut(c, 1.2);
    this.track = track;
    const out = c.createGain();
    out.gain.setValueAtTime(0, c.currentTime);
    out.gain.linearRampToValueAtTime(SONGS[track].level * this.volume, c.currentTime + 1.5);
    out.connect(c.destination);
    this.out = out;
    if (!this.noise) {
      const len = c.sampleRate * 0.5;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    this.step = 0;
    this.next = c.currentTime + 0.05;
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 60);
  }

  stop() {
    const c = this.ctx();
    if (c) this.fadeOut(c, 0.8);
    this.track = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
  }

  /** A short fanfare over the end screen. */
  stinger(win: boolean) {
    const c = this.ctx();
    if (!c || this.volume <= 0) return;
    this.stop();
    const g = c.createGain();
    g.gain.value = 0.5 * this.volume;
    g.connect(c.destination);
    const t = c.currentTime + 0.05;
    const notes: [number, number][] = win ? [[50, 0], [57, 0.14], [62, 0.28], [66, 0.42], [69, 0.42]] : [[50, 0], [49, 0.3], [46, 0.6], [41, 0.6]];
    for (const [n, d] of notes) this.voice(g, c, hz(n), t + d, win ? 1.6 - d : 2, 0.12, "sawtooth", 1800);
    this.voice(g, c, hz(win ? 38 : 34), t, 2.2, 0.16, "triangle", 600);
    setTimeout(() => g.disconnect(), 3000);
  }

  private fadeOut(c: AudioContext, secs: number) {
    const old = this.out;
    if (!old) return;
    old.gain.cancelScheduledValues(c.currentTime);
    old.gain.setValueAtTime(old.gain.value, c.currentTime);
    old.gain.linearRampToValueAtTime(0, c.currentTime + secs);
    setTimeout(() => old.disconnect(), secs * 1000 + 300);
    this.out = null;
  }

  private tick() {
    const c = this.ctx();
    if (!c || !this.track || !this.out) return;
    const song = SONGS[this.track];
    const dt = 60 / song.bpm / 4;
    // A throttled background tab falls behind: skip ahead instead of bursting.
    if (this.next < c.currentTime) this.next = c.currentTime + 0.02;
    while (this.next < c.currentTime + 0.25) {
      this.play16(c, this.out, song, this.step, this.next, dt);
      this.next += dt;
      this.step++;
    }
  }

  private play16(c: AudioContext, out: GainNode, s: Song, step: number, t: number, dt: number) {
    const i = step % 16, bar = Math.floor(step / 16);
    const chord = s.chords[bar % s.chords.length]!;
    const hit = (p: string | undefined) => (p ? p[i] : ".");
    if (i === 0) {
      // Pad: chord tones, softly detuned, held for the bar.
      for (const iv of chord.tones.slice(0, 3)) this.voice(out, c, hz(chord.root + 12 + iv), t, dt * 16, s.pad, "sawtooth", 900, 0.4, 6);
    }
    const b = hit(s.bass.pattern);
    if (b !== ".") this.voice(out, c, hz(chord.root - 12 + (bar % 8 === 7 && i >= 12 ? 7 : 0)), t, dt * 1.6, s.bass.gain * (b === "o" ? 0.6 : 1), "triangle", 500);
    if (s.arp && i % 2 === 0) {
      // Every fourth bar flips the arp upside down for variety.
      const k = s.arp.pattern[(i / 2) % s.arp.pattern.length]!;
      const idx = bar % 4 === 3 ? chord.tones.length - 1 - (k % chord.tones.length) : k % chord.tones.length;
      this.voice(out, c, hz(chord.root + s.arp.octave + chord.tones[idx]!), t, dt * 1.5, s.arp.gain, "square", s.arp.cutoff);
    }
    const k = hit(s.kick);
    if (k !== ".") this.kick(c, out, t, k === "o" ? 0.5 : 1);
    const sn = hit(s.snare);
    if (sn !== ".") this.hiss(c, out, t, 0.12, 1800, sn === "o" ? 0.05 : 0.1);
    const h = hit(s.hat?.pattern);
    if (h !== "." && s.hat) this.hiss(c, out, t, 0.04, 7000, s.hat.gain * (h === "o" ? 0.5 : 1));
  }

  private voice(out: AudioNode, c: AudioContext, f: number, t: number, dur: number, gain: number, type: OscillatorType, cutoff: number, attack = 0.005, detune = 0) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune ? (Math.random() - 0.5) * detune * 2 : 0;
    const flt = c.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(flt).connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private kick(c: AudioContext, out: AudioNode, t: number, amt: number) {
    const o = c.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0.32 * amt, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.32);
  }

  private hiss(c: AudioContext, out: AudioNode, t: number, dur: number, hp: number, gain: number) {
    if (!this.noise) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = hp;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.3, dur + 0.02);
  }
}
