import { describe, expect, it } from "vitest";
import { activeWeapon, newWeaponState } from "./weaponState.ts";
import { weapon } from "./weapons.ts";
import { withAttachment } from "./attachments.ts";

describe("attachments", () => {
  it("extended mag fills the bigger mag on spawn and shows in active stats", () => {
    const ws = newWeaponState(["vanta", "hammer"], ["extmag", null]);
    expect(ws.ammo[0]).toBe(Math.round(weapon("vanta").mag * 1.5));
    expect(activeWeapon(ws).mag).toBe(ws.ammo[0]);
    expect(ws.ammo[1]).toBe(weapon("hammer").mag);
  });
  it("is cached and leaves the knife alone", () => {
    expect(withAttachment(weapon("vanta"), "comp")).toBe(withAttachment(weapon("vanta"), "comp"));
    expect(withAttachment(weapon("knife"), "laser")).toBe(weapon("knife"));
    expect(withAttachment(weapon("vanta"), null)).toBe(weapon("vanta"));
  });
});
