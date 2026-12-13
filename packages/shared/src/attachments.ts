import type { Weapon, WeaponId } from "./weapons.ts";

/** One attachment per gun. Each is a trade-off, never a straight upgrade. */
export type AttachmentId = "laser" | "extmag" | "comp" | "barrel";

export interface AttachmentDef {
  id: AttachmentId;
  name: string;
  blurb: string;
  /** Kills with that gun needed to unlock it. */
  kills: number;
  apply: (w: Weapon) => Weapon;
}

export const ATTACHMENTS: Record<AttachmentId, AttachmentDef> = {
  laser: { id: "laser", name: "Laser Sight", blurb: "Tighter hip fire, slightly slower aim", kills: 5, apply: (w) => ({ ...w, hipSpread: w.hipSpread * 0.65, adsMs: Math.round(w.adsMs * 1.06) }) },
  extmag: { id: "extmag", name: "Extended Mag", blurb: "50% bigger mag, slower reload", kills: 10, apply: (w) => ({ ...w, mag: Math.round(w.mag * 1.5), reserve: Math.round(w.reserve * 1.25), reloadMs: Math.round(w.reloadMs * 1.15) }) },
  comp: { id: "comp", name: "Compensator", blurb: "25% less recoil, slower aim", kills: 25, apply: (w) => ({ ...w, kick: w.kick * 0.75, kickH: w.kickH * 0.7, adsMs: Math.round(w.adsMs * 1.1) }) },
  barrel: { id: "barrel", name: "Long Barrel", blurb: "25% more range, a bit slower to move", kills: 40, apply: (w) => ({ ...w, range: [w.range[0] * 1.25, w.range[1] * 1.25], moveMult: w.moveMult * 0.97 }) },
};
export const ATTACHMENT_IDS = Object.keys(ATTACHMENTS) as AttachmentId[];

const cache = new Map<string, Weapon>();
/** The gun's stats with an attachment applied (cached, so callers can compare by identity). */
export function withAttachment(w: Weapon, att: AttachmentId | null | undefined): Weapon {
  if (!att || !(att in ATTACHMENTS) || w.cls === "melee") return w;
  const key = `${w.id}:${att}`;
  let out = cache.get(key);
  if (!out) { out = ATTACHMENTS[att].apply(w); cache.set(key, out); }
  return out;
}

export const isAttachment = (v: unknown): v is AttachmentId => typeof v === "string" && v in ATTACHMENTS;
export type Attachments = [AttachmentId | null, AttachmentId | null];
export const noAttachments = (): Attachments => [null, null];
export type { WeaponId };
