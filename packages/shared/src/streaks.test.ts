import { describe, expect, it } from "vitest";
import { NO_PERKS, STREAKS, nextStreak, overdriveMods } from "./index.ts";

describe("scorestreaks", () => {
  it("works toward the next reward in order", () => {
    expect(nextStreak(0)?.id).toBe("pulse");
    expect(nextStreak(STREAKS.pulse.kills)?.id).toBe("sentry");
    expect(nextStreak(STREAKS.sentry.kills)?.id).toBe("mortar");
    expect(nextStreak(STREAKS.mortar.kills)?.id).toBe("overdrive");
    expect(nextStreak(STREAKS.overdrive.kills)).toBeNull();
  });

  it("Overdrive speeds you up, halves reloads and heals faster without touching aim", () => {
    const m = overdriveMods(NO_PERKS);
    expect(m.speedMult).toBeGreaterThan(NO_PERKS.speedMult);
    expect(m.reloadMult).toBeCloseTo(NO_PERKS.reloadMult * 0.5);
    expect(m.regenDelay).toBeLessThan(NO_PERKS.regenDelay);
    expect(m.regenRate).toBeGreaterThanOrEqual(NO_PERKS.regenRate);
    expect(m.recoilMult).toBe(NO_PERKS.recoilMult);
  });
});
