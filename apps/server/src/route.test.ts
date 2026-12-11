import { describe, expect, it } from "vitest";

// Mirrors the match id rule in index.ts; full Worker tests come with the
// Cloudflare Vitest pool once real game logic lands.
const MATCH_ID = /^[a-z0-9-]{1,32}$/i;

describe("match id", () => {
  it("accepts room-link ids", () => {
    expect(MATCH_ID.test("lobby")).toBe(true);
    expect(MATCH_ID.test("abc-123")).toBe(true);
  });
  it("rejects junk", () => {
    expect(MATCH_ID.test("")).toBe(false);
    expect(MATCH_ID.test("../etc")).toBe(false);
    expect(MATCH_ID.test("x".repeat(33))).toBe(false);
  });
});
