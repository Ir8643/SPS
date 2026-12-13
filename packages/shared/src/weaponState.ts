import { noAttachments, withAttachment, type Attachments } from "./attachments.ts";
import type { PlayerInput } from "./movement.ts";
import { MELEE, weapon, type WeaponId } from "./weapons.ts";
import { NO_PERKS, type PerkMods } from "./perks.ts";

export interface WeaponState {
  loadout: [WeaponId, WeaponId];
  slot: number;
  ammo: [number, number];
  reserve: [number, number];
  /** Seconds until the next shot may fire. */
  cooldown: number;
  /** Seconds of reload remaining, 0 when not reloading. */
  reload: number;
  /** Seconds of weapon swap remaining. */
  swap: number;
  burstLeft: number;
  /** Aim-down-sights progress 0..1. */
  ads: number;
  /** Shots fired in the current string, for recoil. */
  shotIndex: number;
  /** Seconds since the last shot. */
  sinceShot: number;
  meleeCd: number;
  /** Seconds a trigger pull stays buffered for semi/burst guns. */
  queued: number;
  triggerHeld: boolean;
  meleeHeld: boolean;
  /** Attachment on each slot's gun. */
  att?: Attachments;
}

export function newWeaponState(loadout: [WeaponId, WeaponId], att: Attachments = noAttachments()): WeaponState {
  const a = withAttachment(weapon(loadout[0]), att[0]), b = withAttachment(weapon(loadout[1]), att[1]);
  return {
    loadout: [...loadout], slot: 0, ammo: [a.mag, b.mag], reserve: [a.reserve, b.reserve],
    cooldown: 0, reload: 0, swap: 0.2, burstLeft: 0, ads: 0, shotIndex: 0, sinceShot: 99, meleeCd: 0, queued: 0,
    triggerHeld: false, meleeHeld: false, att: [...att],
  };
}

export const cloneWeapon = (w: WeaponState): WeaponState => ({
  ...w, loadout: [...w.loadout], ammo: [...w.ammo], reserve: [...w.reserve], att: w.att ? [...w.att] : undefined,
});

export const activeWeapon = (w: WeaponState) => withAttachment(weapon(w.loadout[w.slot] ?? w.loadout[0]), w.att?.[w.slot]);

export interface WeaponStepResult {
  /** Number of shots fired this tick (0 or 1, more only at extreme fire rates). */
  shots: number;
  melee: boolean;
  /** Indices (shotIndex) of each shot fired, for recoil and spread seeds. */
  shotIndices: number[];
}

/**
 * Deterministic weapon step, shared by client prediction and the server.
 * `sprinting` blocks firing; `canAct` is false while dead or mantling.
 */
export function stepWeapon(ws: WeaponState, input: PlayerInput, dt: number, sprinting: boolean, canAct: boolean, mods: PerkMods = NO_PERKS): WeaponStepResult {
  const out: WeaponStepResult = { shots: 0, melee: false, shotIndices: [] };
  const triggerPressed = input.fire && !ws.triggerHeld;
  const meleePressed = input.melee && !ws.meleeHeld;
  ws.triggerHeld = input.fire;
  ws.meleeHeld = input.melee;
  ws.cooldown = Math.max(-0.05, ws.cooldown - dt);
  ws.meleeCd = Math.max(0, ws.meleeCd - dt);
  ws.sinceShot += dt;
  ws.queued = triggerPressed ? 0.3 : Math.max(0, ws.queued - dt);
  if (ws.sinceShot > 0.35) ws.shotIndex = 0;

  let w = activeWeapon(ws);

  // Swap.
  const wantSlot = input.slot === 1 ? 1 : 0;
  if (wantSlot !== ws.slot && ws.loadout[wantSlot] !== ws.loadout[ws.slot]) {
    ws.slot = wantSlot;
    ws.swap = 0.25 * mods.swapMult;
    ws.reload = 0;
    ws.burstLeft = 0;
    w = activeWeapon(ws);
  }
  if (ws.swap > 0) ws.swap = Math.max(0, ws.swap - dt);

  // ADS.
  const adsRate = dt / ((w.adsMs * mods.adsMult) / 1000);
  const wantAds = input.ads && canAct && !sprinting && ws.reload <= 0 && w.mode !== "melee";
  ws.ads = Math.max(0, Math.min(1, ws.ads + (wantAds ? adsRate : -adsRate * 1.3)));

  if (!canAct) { ws.burstLeft = 0; return out; }

  // Melee (any weapon, or the knife's primary fire).
  const knife = w.mode === "melee";
  if ((meleePressed || (knife && input.fire)) && ws.meleeCd <= 0 && ws.swap <= 0) {
    ws.meleeCd = MELEE.cooldown;
    ws.reload = 0;
    ws.burstLeft = 0;
    out.melee = true;
    return out;
  }
  if (knife) return out;

  // Reload.
  const s = ws.slot;
  if (ws.reload > 0) {
    ws.reload -= dt;
    if (ws.reload <= 0) {
      ws.reload = 0;
      const take = Math.min(w.mag - (ws.ammo[s] ?? 0), ws.reserve[s] ?? 0);
      ws.ammo[s] = (ws.ammo[s] ?? 0) + take;
      ws.reserve[s] = (ws.reserve[s] ?? 0) - take;
    }
    return out;
  }
  const ammo = ws.ammo[s] ?? 0;
  if ((input.reload || (ammo === 0 && (input.fire || ws.sinceShot > 0.25))) && ammo < w.mag && (ws.reserve[s] ?? 0) > 0) {
    ws.reload = (w.reloadMs * mods.reloadMult) / 1000;
    ws.burstLeft = 0;
    return out;
  }

  if (ws.swap > 0 || sprinting) { ws.burstLeft = 0; return out; }

  const interval = 60 / w.rpm;
  let wantFire = false;
  if (w.mode === "auto") wantFire = input.fire;
  else if (w.mode === "burst") {
    if (ws.queued > 0 && ws.burstLeft === 0 && ws.cooldown <= 0) { ws.burstLeft = w.burst ?? 3; ws.queued = 0; }
    wantFire = ws.burstLeft > 0;
  } else wantFire = ws.queued > 0;

  while (wantFire && ws.cooldown <= 0 && (ws.ammo[s] ?? 0) > 0) {
    ws.ammo[s] = (ws.ammo[s] ?? 0) - 1;
    out.shots++;
    out.shotIndices.push(ws.shotIndex);
    ws.shotIndex++;
    ws.sinceShot = 0;
    if (w.mode !== "auto" && w.mode !== "burst") ws.queued = 0;
    if (w.mode === "burst") {
      ws.burstLeft--;
      ws.cooldown += ws.burstLeft > 0 ? interval : interval * 3;
      if (ws.burstLeft <= 0) break;
    } else {
      ws.cooldown += interval;
    }
    if (w.mode !== "auto" && w.mode !== "burst") break;
  }
  if ((ws.ammo[s] ?? 0) === 0) ws.burstLeft = 0;
  return out;
}
