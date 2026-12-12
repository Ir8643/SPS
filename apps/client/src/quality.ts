/**
 * Graphics presets. Phones (iPhone especially) get a light preset: no real-time shadows,
 * no dynamic lights, fewer particles and a render resolution that adapts to hold the frame rate.
 */
export type QualityId = "low" | "medium" | "high";
export type QualitySetting = QualityId | "auto";

export interface QualityPreset {
  /** Pixel-ratio range for dynamic resolution. */
  minDpr: number;
  maxDpr: number;
  antialias: boolean;
  shadows: boolean;
  shadowSize: number;
  /** Pooled point lights for explosions (fixed count so shaders never recompile mid-match). */
  lights: number;
  /** Multiplier on ambient particle and skyline counts. */
  detail: number;
  /** Frame rate the dynamic resolution aims for. */
  targetFps: number;
}

export const PRESETS: Record<QualityId, QualityPreset> = {
  low: { minDpr: 0.6, maxDpr: 1, antialias: false, shadows: false, shadowSize: 0, lights: 0, detail: 0.35, targetFps: 55 },
  medium: { minDpr: 0.75, maxDpr: 1.5, antialias: false, shadows: true, shadowSize: 1024, lights: 1, detail: 0.7, targetFps: 55 },
  high: { minDpr: 1, maxDpr: 2, antialias: true, shadows: true, shadowSize: 2048, lights: 2, detail: 1, targetFps: 55 },
};

const nav = typeof navigator !== "undefined" ? navigator : undefined;
export const IS_IOS = !!nav && (/iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1));
const COARSE = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

export function autoQuality(): QualityId {
  if (IS_IOS || COARSE) return "low";
  const mem = (nav as Navigator & { deviceMemory?: number } | undefined)?.deviceMemory ?? 8;
  const cores = nav?.hardwareConcurrency ?? 8;
  return mem <= 4 || cores <= 4 ? "medium" : "high";
}

export function resolveQuality(s: QualitySetting | undefined): QualityPreset {
  return PRESETS[!s || s === "auto" ? autoQuality() : s];
}

/** Nudges the pixel ratio up or down to hold the target frame rate. */
export class DynamicResolution {
  dpr: number;
  private frames = 0;
  private time = 0;
  constructor(private readonly q: QualityPreset) {
    this.dpr = Math.min(devicePixelRatio, q.maxDpr);
  }
  /** Returns a new pixel ratio when it should change, else null. */
  update(dt: number): number | null {
    this.frames++;
    this.time += dt;
    if (this.time < 1.5) return null;
    const fps = this.frames / this.time;
    this.frames = 0;
    this.time = 0;
    const max = Math.min(devicePixelRatio, this.q.maxDpr);
    let next = this.dpr;
    if (fps < this.q.targetFps - 8) next = Math.max(this.q.minDpr, this.dpr - 0.15);
    else if (fps > this.q.targetFps + 3) next = Math.min(max, this.dpr + 0.05);
    if (Math.abs(next - this.dpr) < 0.01) return null;
    this.dpr = next;
    return next;
  }
}
