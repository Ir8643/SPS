import { describe, expect, it } from "vitest";
import { STREAKS, nextStreak } from "./index.ts";

describe("scorestreaks", () => {
  it("works toward the next reward in order", () => {
    expect(nextStreak(0)?.id).toBe("pulse");
    expect(nextStreak(STREAKS.pulse.kills)?.id).toBe("mortar");
    expect(nextStreak(STREAKS.mortar.kills)).toBeNull();
  });
});
